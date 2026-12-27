// Customer-facing commerce API; shared by the standalone storefront and legacy API host.
//
//   GET  /api/shop/catalog                 -> { success, catalog }
//   POST /api/shop/orders                  -> { success, order }    cash-on-delivery order with stock holds
//   GET  /api/shop/orders/:number?phone=   -> { success, order }    status lookup (phone must match)
//   POST /api/shop/orders/:number/cancel   -> { success, order }    customer cancels their own pending order
//   GET  /api/shop/orders                  -> { success, orders }   the signed-in customer's own orders (Bearer)
//
// A customer may cancel an order only while it is still pending (the shop has not confirmed it yet).
// Cancelling releases the stock hold at once, records an audit event and notifies the customer on
// the configured channels. Confirmed, shipped or delivered orders are cancelled by staff only.
//
// Products.remaining_stock remains physical on-hand stock. Active COD reservations are stored separately
// and deducted from public availability. Order creation locks products in ascending ID order, checks live
// holds, then writes the order, its lines, and its holds in one InnoDB transaction.
//
// When the request carries a valid customer bearer token, the order is attached to that account and the
// account's name / e-mail / phone are used as the order identity; a token that no longer resolves answers
// 401 SESSION_EXPIRED so the storefront can drop the stale session instead of silently placing a guest order.
const {randomInt, createHash} = require("node:crypto");
const {buildCatalog, shopSettings, deliveryFeeFor, round2, isSellable, toShopProduct} = require("./catalogRules");
const {EMAIL_PATTERN, normaliseEmail, resolveCustomer} = require("./customerAuth");
const {notifyOrderStatus, notifyNewOrder, outcomeNote} = require("./notify");
const {normalisePhone} = require("./phone");
const {normalisePromoCode, promoFromRow, promoStatus, promoDiscount} = require("./promo");
const {normaliseStockAlert, STOCK_ALERT_RATE_LIMIT} = require("./stockAlerts");

const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"];
const MAX_LINES = 100;
// Module scope (not per registration) so the staff back office can drop it after a stock change.
let catalogCache = null;
const invalidateShopCatalog = () => {
    catalogCache = null;
};
const ORDERS_PER_CUSTOMER = 50;
const CATALOG_CACHE_MS = 5 * 1000;
const ORDER_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 8};
const LOOKUP_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 24};
const ACCOUNT_ORDERS_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 60};
const CANCEL_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 10};
const PROMO_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 24};
const EXPIRY_BATCH_SIZE = 100;
const EXPIRY_INTERVAL_MS = 30 * 1000;

/**
 * Whether an expired stock hold also cancels its pending order (SHOP_AUTO_CANCEL_PENDING=1).
 * Off by default: with the /equipe back office, a lapsed hold should release its units but leave
 * the order pending so the team can still confirm it after re-checking stock.
 */
const autoCancelPending = (env = process.env) => String(env.SHOP_AUTO_CANCEL_PENDING ?? "0").trim() === "1";

const ensureShopTables = async (pool) => {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_number VARCHAR(40) NOT NULL UNIQUE,
        idempotency_key VARCHAR(100) NULL UNIQUE,
        request_hash CHAR(64) NULL,
        status ENUM('pending','confirmed','shipped','delivered','cancelled') NOT NULL DEFAULT 'pending',
        customer_name VARCHAR(160) NOT NULL,
        customer_phone VARCHAR(20) NOT NULL,
        customer_email VARCHAR(160) NULL,
        customer_id INT NULL,
        delivery_method ENUM('delivery','pickup') NOT NULL DEFAULT 'delivery',
        city VARCHAR(120) NULL,
        address TEXT NULL,
        notes TEXT NULL,
        payment_method VARCHAR(30) NOT NULL DEFAULT 'cash_on_delivery',
        language VARCHAR(5) NOT NULL DEFAULT 'fr',
        subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
        delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
        total DECIMAL(12,2) NOT NULL DEFAULT 0,
        reservation_expires_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_shop_orders_status (status),
        INDEX idx_shop_orders_phone (customer_phone),
        INDEX idx_shop_orders_created (created_at),
        INDEX idx_shop_orders_expiry (status, reservation_expires_at),
        INDEX idx_shop_orders_customer (customer_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shop_orders'"
    );
    const columnNames = new Set(columns.map((column) => column.COLUMN_NAME));
    if (!columnNames.has("request_hash")) {
        await pool.execute("ALTER TABLE shop_orders ADD COLUMN request_hash CHAR(64) NULL AFTER idempotency_key");
    }
    if (!columnNames.has("reservation_expires_at")) {
        await pool.execute("ALTER TABLE shop_orders ADD COLUMN reservation_expires_at DATETIME NULL AFTER total");
        await pool.execute("ALTER TABLE shop_orders ADD INDEX idx_shop_orders_expiry (status, reservation_expires_at)");
    }
    if (!columnNames.has("customer_id")) {
        await pool.execute("ALTER TABLE shop_orders ADD COLUMN customer_id INT NULL AFTER customer_email");
        await pool.execute("ALTER TABLE shop_orders ADD INDEX idx_shop_orders_customer (customer_id, created_at)");
    }
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_order_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        product_id INT NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        unit_price DECIMAL(10,2) NOT NULL,
        quantity INT NOT NULL,
        line_total DECIMAL(12,2) NOT NULL,
        INDEX idx_shop_order_items_order (order_id),
        INDEX idx_shop_order_items_product (product_id),
        CONSTRAINT fk_shop_order_items_order FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_stock_reservations (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        product_id INT NOT NULL,
        quantity INT NOT NULL,
        status ENUM('reserved','expired','released','consumed') NOT NULL DEFAULT 'reserved',
        expires_at DATETIME NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_shop_reservation_order_product (order_id, product_id),
        INDEX idx_shop_reservations_product_live (product_id, status, expires_at),
        INDEX idx_shop_reservations_expiry (status, expires_at),
        CONSTRAINT fk_shop_reservations_order FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_order_events (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        type ENUM('created','confirmed','shipped','delivered','cancelled','expired','note','notified') NOT NULL,
        note VARCHAR(500) NULL,
        actor_id INT NULL,
        actor_name VARCHAR(160) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_shop_order_events_order (order_id, id),
        INDEX idx_shop_order_events_type (type, created_at),
        CONSTRAINT fk_shop_order_events_order FOREIGN KEY (order_id) REFERENCES shop_orders(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    // Tables created before customer notifications existed lack 'notified' in the ENUM.
    const [eventColumns] = await pool.execute(
        "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shop_order_events' AND COLUMN_NAME = 'type'"
    );
    if (eventColumns.length > 0 && !String(eventColumns[0].COLUMN_TYPE).includes("'notified'")) {
        await pool.execute(
            "ALTER TABLE shop_order_events MODIFY COLUMN type ENUM('created','confirmed','shipped','delivered','cancelled','expired','note','notified') NOT NULL"
        );
    }
};

/**
 * Append an audit row to an order's history. `executor` may be a pool or a transaction
 * connection, so the event lands in the same transaction as the state change it describes.
 */
const recordOrderEvent = (executor, {orderId, type, note = null, actorId = null, actorName = null}) =>
    executor.execute(
        "INSERT INTO shop_order_events (order_id, type, note, actor_id, actor_name) VALUES (?, ?, ?, ?, ?)",
        [orderId, type, note ? String(note).slice(0, 500) : null, actorId, actorName]
    );

/**
 * Attach unlinked orders (`customer_id IS NULL`) to an account — but only through contact
 * details that account has PROVEN: the e-mail if `email_verified_at` is set, the phone if
 * `phone_verified_at` is set. An unverified sign-up claims nothing, so nobody can read another
 * shopper's orders just by typing their address or number at sign-up. Orders already attached
 * to an account are never moved. Returns the number of orders claimed.
 */
const claimGuestOrders = async (executor, account) => {
    const email = account.email && account.email_verified_at ? String(account.email).trim().toLowerCase() : "";
    const phone = account.phone && account.phone_verified_at ? normalisePhone(account.phone) : null;
    const matches = [];
    const params = [Number(account.id)];
    if (email) {
        matches.push("(customer_email IS NOT NULL AND LOWER(customer_email) = ?)");
        params.push(email);
    }
    if (phone) {
        matches.push("customer_phone = ?");
        params.push(phone);
    }
    if (matches.length === 0) return 0;
    const [result] = await executor.execute(
        `UPDATE shop_orders SET customer_id = ?
         WHERE customer_id IS NULL AND (${matches.join(" OR ")})`,
        params
    );
    return Number(result.affectedRows) || 0;
};

/** Return currently active held quantities for product IDs. Call after locking product rows in writes. */
const activeReservationQuantities = async (executor, productIds) => {
    if (!productIds.length) return new Map();
    const placeholders = productIds.map(() => "?").join(",");
    const [rows] = await executor.execute(
        `SELECT r.product_id, SUM(r.quantity) AS reserved_quantity
         FROM shop_stock_reservations r
         INNER JOIN shop_orders o ON o.id = r.order_id
         WHERE r.product_id IN (${placeholders})
           AND r.status = 'reserved'
           AND r.expires_at > UTC_TIMESTAMP()
           AND o.status IN ('pending','confirmed','shipped')
         GROUP BY r.product_id`,
        productIds
    );
    return new Map(rows.map((row) => [Number(row.product_id), Number(row.reserved_quantity) || 0]));
};

const availableStock = (physical, reserved = 0) => Math.max(0, Math.trunc(Number(physical) || 0) - (Number(reserved) || 0));
const asUtcDateTime = (date) => date.toISOString().slice(0, 19).replace("T", " ");
const asUtcIso = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    const text = String(value).trim();
    return /Z$|[+-]\d\d:\d\d$/.test(text) ? new Date(text).toISOString() : `${text.replace(" ", "T")}Z`;
};

/** Expire due pending orders and their holds atomically. Live-availability checks also filter by UTC expiry. */
const expireShopReservations = async (pool, batchSize = EXPIRY_BATCH_SIZE, options = {}) => {
    const env = options.env ?? process.env;
    const cancelOrder = autoCancelPending(env);
    const limit = Math.min(1000, Math.max(1, Math.trunc(Number(batchSize) || EXPIRY_BATCH_SIZE)));
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        // Only orders that still hold at least one reserved row are due: once the hold has been
        // released, the same order is not selected again on the next pass.
        const [orders] = await connection.execute(
            `SELECT o.id FROM shop_orders o
             WHERE o.status = 'pending' AND o.reservation_expires_at IS NOT NULL
               AND o.reservation_expires_at <= UTC_TIMESTAMP()
               AND EXISTS (SELECT 1 FROM shop_stock_reservations r
                           WHERE r.order_id = o.id AND r.status = 'reserved')
             ORDER BY o.reservation_expires_at, o.id
             LIMIT ? FOR UPDATE SKIP LOCKED`,
            [limit]
        );
        for (const order of orders) {
            await connection.execute(
                "UPDATE shop_stock_reservations SET status = 'expired' WHERE order_id = ? AND status = 'reserved' AND expires_at <= UTC_TIMESTAMP()",
                [order.id]
            );
            if (cancelOrder) {
                await connection.execute(
                    "UPDATE shop_orders SET status = 'cancelled' WHERE id = ? AND status = 'pending' AND reservation_expires_at <= UTC_TIMESTAMP()",
                    [order.id]
                );
                await recordOrderEvent(connection, {orderId: order.id, type: "expired", note: "Stock hold expired"});
            } else {
                // Units return to sale, the order stays pending for the team to confirm or cancel.
                await recordOrderEvent(connection, {
                    orderId: order.id,
                    type: "expired",
                    note: "Réservation de stock expirée — unités remises en vente, commande maintenue en attente"
                });
            }
        }
        await connection.commit();
        return orders.length;
    } catch (error) {
        try { await connection.rollback(); } catch { /* keep the original failure */ }
        throw error;
    } finally {
        connection.release();
    }
};

const clean = (value, max) => {
    const text = String(value ?? "").trim().replace(/\s+/g, " ");
    return text ? text.slice(0, max) : "";
};

const cleanMultiline = (value, max) => {
    const text = String(value ?? "").replace(/\r\n/g, "\n").trim();
    return text ? text.slice(0, max) : "";
};

const normaliseExpectedQuote = (input) => {
    if (input === undefined || input === null) return {value: null};
    if (!input || typeof input !== "object" || !Array.isArray(input.items) || input.items.length === 0 || input.items.length > MAX_LINES) {
        return {error: "Devis invalide"};
    }
    if (!["delivery", "pickup"].includes(input.delivery_method)) return {error: "Mode de réception invalide"};
    const quantities = new Map();
    for (const line of input.items) {
        const productId = Number(line?.product_id);
        const quantity = Number(line?.quantity);
        const unitPrice = Number(line?.unit_price);
        if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0 ||
            !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100000000) {
            return {error: "Devis invalide"};
        }
        const previous = quantities.get(productId);
        if (previous && previous.unitPrice !== round2(unitPrice)) return {error: "Devis invalide"};
        quantities.set(productId, {quantity: (previous?.quantity || 0) + quantity, unitPrice: round2(unitPrice)});
    }
    const subtotal = Number(input.subtotal);
    const deliveryFee = Number(input.delivery_fee);
    const total = Number(input.total);
    // Optional promo discount the shopper was shown (0 when no code is applied).
    const discount = input.discount === undefined || input.discount === null ? 0 : Number(input.discount);
    if (![subtotal, deliveryFee, total, discount].every((value) => Number.isFinite(value) && value >= 0 && value <= 100000000)) {
        return {error: "Devis invalide"};
    }
    return {
        value: {
            deliveryMethod: input.delivery_method,
            quantities,
            subtotal: round2(subtotal),
            discount: round2(discount),
            deliveryFee: round2(deliveryFee),
            total: round2(total)
        }
    };
};

const expectedQuoteMatches = (expected, method, lines, subtotal, deliveryFee, total, discount = 0) => {
    if (!expected) return true;
    if (expected.deliveryMethod !== method || expected.subtotal !== subtotal ||
        (expected.discount || 0) !== round2(discount) ||
        expected.deliveryFee !== deliveryFee || expected.total !== total || expected.quantities.size !== lines.length) return false;
    return lines.every((line) => {
        const quoted = expected.quantities.get(line.product_id);
        return quoted && quoted.quantity === line.quantity && quoted.unitPrice === line.unit_price;
    });
};

// Validate + normalise the order body. Returns { error, field? } or { value }.
// `account` ({id, name, email, phone}) is the signed-in customer when the request carried a
// valid bearer token: the order is then attached to that account and its profile is the
// authoritative identity, so the guest contact rules below only apply to what it cannot supply
// (the delivery phone, when the account has none on file).
const normaliseOrder = (body = {}, settings, account = null) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {error: "Commande invalide", field: "body"};
    const customer = body.customer || {};
    const delivery = body.delivery || {};
    const name = account ? clean(account.name, 160) : clean(customer.name, 160);
    if (name.length < 2) return {error: "Nom requis", field: "name"};
    const accountPhone = account && account.phone ? normalisePhone(account.phone) : null;
    const phone = accountPhone || normalisePhone(customer.phone);
    if (!phone) return {error: "Numéro de téléphone invalide", field: "phone"};
    // An account always has a (validated) e-mail; guests may leave it empty, but not malformed.
    const email = account ? normaliseEmail(account.email) : clean(customer.email, 160) || null;
    if (account && !email) return {error: "E-mail invalide", field: "email"};
    if (email && !EMAIL_PATTERN.test(email)) return {error: "E-mail invalide", field: "email"};
    const method = delivery.method === "pickup" && settings.pickup_enabled ? "pickup" : "delivery";
    const expectedQuote = normaliseExpectedQuote(body.expected_quote);
    if (expectedQuote.error) return {error: expectedQuote.error, field: "expected_quote"};
    const city = clean(delivery.city, 120);
    const address = cleanMultiline(delivery.address, 500);
    if (method === "delivery" && !city) return {error: "Ville requise", field: "city"};
    if (method === "delivery" && address.length < 5) return {error: "Adresse requise", field: "address"};
    if (!Array.isArray(body.items) || body.items.length === 0) return {error: "Panier vide", field: "items"};
    if (body.items.length > MAX_LINES) return {error: `Maximum ${MAX_LINES} articles`, field: "items"};
    const quantities = new Map();
    for (const item of body.items) {
        const productId = Number(item?.product_id);
        const quantity = Number(item?.quantity);
        if (!Number.isSafeInteger(productId) || productId <= 0) return {error: "Article invalide", field: "items"};
        if (!Number.isSafeInteger(quantity) || quantity <= 0) return {error: "Quantité invalide", field: "items"};
        quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }
    for (const quantity of quantities.values()) {
        if (quantity > settings.max_quantity_per_line) {
            return {error: `Maximum ${settings.max_quantity_per_line} par article`, field: "items"};
        }
    }
    const idempotencyKey = clean(body.idempotency_key, 100) || null;
    // Optional promo code: present-but-malformed is an error, absent/empty means no code.
    const rawPromo = body.promo_code === undefined || body.promo_code === null ? "" : String(body.promo_code).trim();
    const promoCode = rawPromo ? normalisePromoCode(rawPromo) : null;
    if (rawPromo && !promoCode) return {error: "Code promo invalide", field: "promo_code"};
    const customerId = account ? Number(account.id) : null;
    const requestHash = createHash("sha256").update(JSON.stringify({
        customerId,
        name,
        phone,
        email: email || null,
        method,
        city: method === "delivery" ? city : null,
        address: method === "delivery" ? address : null,
        notes: cleanMultiline(body.notes, 1000) || null,
        language: body.language === "ar" ? "ar" : "fr",
        promoCode,
        items: [...quantities.entries()].sort((a, b) => a[0] - b[0])
    })).digest("hex");
    return {
        value: {
            idempotencyKey,
            expectedQuote: expectedQuote.value,
            requestHash,
            promoCode,
            customerId,
            name,
            phone,
            email: email || null,
            method,
            city: method === "delivery" ? city : null,
            address: method === "delivery" ? address : null,
            notes: cleanMultiline(body.notes, 1000) || null,
            language: body.language === "ar" ? "ar" : "fr",
            quantities
        }
    };
};

const randomCode = (length) => {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < length; i++) code += alphabet[randomInt(alphabet.length)];
    return code;
};

const orderNumber = (date = new Date()) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `WEB-${String(date.getFullYear()).slice(2)}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${randomCode(5)}`;
};

const publicOrder = (order, items) => ({
    order_number: order.order_number,
    status: order.status,
    created_at: order.created_at instanceof Date ? order.created_at.toISOString() : order.created_at,
    updated_at: order.updated_at instanceof Date ? order.updated_at.toISOString() : order.updated_at,
    reservation_expires_at: asUtcIso(order.reservation_expires_at),
    delivery: {method: order.delivery_method},
    payment_method: order.payment_method,
    subtotal: Number(order.subtotal),
    discount: Number(order.discount) || 0,
    promo_code: order.promo_code || null,
    delivery_fee: Number(order.delivery_fee),
    total: Number(order.total),
    items: items.map((item) => ({
        product_id: item.product_id,
        name: item.product_name,
        unit_price: Number(item.unit_price),
        quantity: item.quantity,
        line_total: Number(item.line_total)
    }))
});

const loadOrder = async (executor, where, params) => {
    const [orders] = await executor.execute(`SELECT * FROM shop_orders WHERE ${where} LIMIT 1`, params);
    if (orders.length === 0) return null;
    const [items] = await executor.execute(
        "SELECT * FROM shop_order_items WHERE order_id = ? ORDER BY id",
        [orders[0].id]
    );
    return publicOrder(orders[0], items);
};

// Small in-memory limiter for order creation (per IP). Use a shared store when running multiple API replicas.
const createRateLimiter = ({windowMs, max}) => {
    const hits = new Map();
    return (key) => {
        const now = Date.now();
        const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
        recent.push(now);
        hits.set(key, recent);
        if (hits.size > 5000) {
            for (const [k, list] of hits) if (list.every((t) => now - t >= windowMs)) hits.delete(k);
        }
        return recent.length <= max;
    };
};

/**
 * @param {import("express").Express} app
 * @param {() => import("mysql2/promise").Pool} getPool
 */
const registerShopRoutes = (app, getPool, options = {}) => {
    const env = () => options.env ?? process.env;
    const allowOrder = createRateLimiter(ORDER_RATE_LIMIT);
    const allowLookup = createRateLimiter(LOOKUP_RATE_LIMIT);
    const allowAccountOrders = createRateLimiter(ACCOUNT_ORDERS_RATE_LIMIT);
    const allowCancel = createRateLimiter(CANCEL_RATE_LIMIT);
    const allowPromo = createRateLimiter(PROMO_RATE_LIMIT);
    const allowStockAlert = createRateLimiter(STOCK_ALERT_RATE_LIMIT);

    /** The account behind a request, or a 401 response already sent. Throws only on database faults. */
    const callerOf = async (req, res, pool) => {
        const caller = await resolveCustomer(req, pool);
        if (caller.kind === "customer") return caller;
        if (caller.kind === "expired") {
            res.status(401).json({success: false, code: "SESSION_EXPIRED", error: "Session expirée, reconnectez-vous"});
            return null;
        }
        res.status(401).json({success: false, code: "AUTH_REQUIRED", error: "Connexion requise"});
        return null;
    };

    // Check a promo code against the live catalogue prices before checkout shows a discount.
    // Body: { code, items: [{product_id, quantity}], delivery_method? }
    app.post("/api/shop/promo/validate", async (req, res) => {
        if (!allowPromo(req.ip || "unknown")) {
            return res.status(429).json({success: false, error: "Trop de tentatives, réessayez plus tard"});
        }
        const body = req.body || {};
        const code = normalisePromoCode(body.code);
        if (!code) return res.status(400).json({success: false, error: "Code promo invalide", field: "code"});
        if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_LINES) {
            return res.status(400).json({success: false, error: "Panier vide", field: "items"});
        }
        const quantities = new Map();
        for (const item of body.items) {
            const productId = Number(item?.product_id);
            const quantity = Number(item?.quantity);
            if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
                return res.status(400).json({success: false, error: "Article invalide", field: "items"});
            }
            quantities.set(productId, (quantities.get(productId) || 0) + quantity);
        }
        const settings = shopSettings(env());
        const method = body.delivery_method === "pickup" && settings.pickup_enabled ? "pickup" : "delivery";
        const productIds = [...quantities.keys()].sort((a, b) => a - b);
        const pool = getPool();
        try {
            const marks = productIds.map(() => "?").join(",");
            const [rows] = await pool.execute(`SELECT * FROM products WHERE id IN (${marks})`, productIds);
            const byId = new Map(rows.map((row) => [Number(row.id), row]));
            let subtotal = 0;
            for (const [productId, quantity] of quantities) {
                const row = byId.get(productId);
                if (!row || !isSellable(row)) {
                    return res.status(409).json({success: false, code: "ITEM_UNAVAILABLE", error: "Un article du panier n'est plus disponible"});
                }
                subtotal = round2(subtotal + toShopProduct(row).price * quantity);
            }
            const [promoRows] = await pool.execute("SELECT * FROM shop_promos WHERE code = ? LIMIT 1", [code]);
            const promo = promoRows.length > 0 ? promoFromRow(promoRows[0]) : null;
            const status = promoStatus(promo, subtotal);
            if (!status.ok) {
                return res.status(status.code === "PROMO_INVALID" ? 404 : 409).json({
                    success: false,
                    code: status.code,
                    error: status.error,
                    ...(status.min_subtotal ? {min_subtotal: status.min_subtotal} : {})
                });
            }
            const discount = promoDiscount(promo, subtotal);
            const deliveryFee = deliveryFeeFor(subtotal, method, settings);
            res.json({
                success: true,
                promo: {
                    code: promo.code,
                    kind: promo.kind,
                    value: promo.value,
                    discount,
                    subtotal,
                    delivery_fee: deliveryFee,
                    total: round2(subtotal - discount + deliveryFee)
                }
            });
        } catch (error) {
            console.error("Shop promo validate error:", error);
            res.status(500).json({success: false, error: "Code promo indisponible"});
        }
    });

    // "Prévenez-moi quand il revient": shoppers leave an e-mail and/or phone for an out-of-stock product.
    // Body: { product_id, email?, phone?, language? }
    app.post("/api/shop/stock-alerts", async (req, res) => {
        if (!allowStockAlert(req.ip || "unknown")) {
            return res.status(429).json({success: false, error: "Trop de demandes, réessayez plus tard"});
        }
        const parsed = normaliseStockAlert(req.body);
        if (parsed.error) return res.status(400).json({success: false, error: parsed.error, field: parsed.field});
        const {productId, email, phone, language} = parsed.value;
        const pool = getPool();
        try {
            const [rows] = await pool.execute("SELECT * FROM products WHERE id = ? LIMIT 1", [productId]);
            if (rows.length === 0 || !isSellable(rows[0])) {
                return res.status(404).json({success: false, error: "Produit introuvable"});
            }
            const reserved = await activeReservationQuantities(pool, [productId]);
            const inStock = availableStock(rows[0].remaining_stock, reserved.get(productId) || 0) > 0;
            // One pending alert per (product, contact): a second request updates the language only.
            const [existing] = await pool.execute(
                "SELECT id FROM shop_stock_alerts WHERE product_id = ? AND status = 'pending' AND (email <=> ?) AND (phone <=> ?) LIMIT 1",
                [productId, email, phone]
            );
            if (existing.length > 0) {
                await pool.execute("UPDATE shop_stock_alerts SET language = ? WHERE id = ?", [language, existing[0].id]);
                return res.json({success: true, alert: {product_id: productId, in_stock: inStock, email, phone}});
            }
            const [result] = await pool.execute(
                "INSERT INTO shop_stock_alerts (product_id, email, phone, language) VALUES (?, ?, ?, ?)",
                [productId, email, phone, language]
            );
            res.status(201).json({
                success: true,
                alert: {id: Number(result.insertId), product_id: productId, in_stock: inStock, email, phone}
            });
        } catch (error) {
            console.error("Shop stock alert error:", error);
            res.status(500).json({success: false, error: "Alerte indisponible"});
        }
    });

    app.get("/api/shop/catalog", async (req, res) => {
        try {
            const forceFresh = req.query.fresh === "1";
            if (!forceFresh && catalogCache && Date.now() - catalogCache.at < CATALOG_CACHE_MS) {
                return res.json({success: true, catalog: catalogCache.catalog});
            }
            const pool = getPool();
            const [products] = await pool.execute("SELECT * FROM products WHERE is_active = 1");
            const [categories] = await pool.execute("SELECT * FROM categories");
            const productIds = products.map((row) => Number(row.id));
            const reserved = await activeReservationQuantities(pool, productIds);
            const sellableProducts = products.map((row) => ({
                ...row,
                remaining_stock: availableStock(row.remaining_stock, reserved.get(Number(row.id)) || 0)
            }));
            const soldByProduct = new Map();
            try {
                const [sold] = await pool.execute(
                    "SELECT product_id, SUM(quantity) AS sold FROM sales WHERE product_id IS NOT NULL GROUP BY product_id"
                );
                for (const row of sold) soldByProduct.set(Number(row.product_id), Number(row.sold) || 0);
            } catch {
                // No local `sales` table: best-sellers are simply empty.
            }
            const catalog = buildCatalog({
                products: sellableProducts,
                categories,
                soldByProduct,
                source: "api",
                env: env()
            });
            catalogCache = {at: Date.now(), catalog};
            res.json({success: true, catalog});
        } catch (error) {
            console.error("Shop catalogue error:", error);
            res.status(500).json({success: false, error: "Catalogue indisponible"});
        }
    });

    app.post("/api/shop/orders", async (req, res) => {
        const settings = shopSettings();
        const pool = getPool();
        // Signed-in shoppers order under their account; a stale token must not quietly become a guest order.
        let account = null;
        try {
            const caller = await resolveCustomer(req, pool);
            if (caller.kind === "expired") {
                return res.status(401).json({
                    success: false,
                    code: "SESSION_EXPIRED",
                    error: "Session expirée, reconnectez-vous"
                });
            }
            if (caller.kind === "customer") {
                const row = caller.customer;
                account = {id: Number(row.id), name: row.name, email: row.email, phone: row.phone || null};
            }
        } catch (error) {
            console.error("Shop order session lookup error:", error);
            return res.status(500).json({success: false, error: "La commande n'a pas pu être enregistrée"});
        }
        const parsed = normaliseOrder(req.body, settings, account);
        if (parsed.error) return res.status(400).json({success: false, error: parsed.error, field: parsed.field});
        const order = parsed.value;

        try {
            if (order.idempotencyKey) {
                const [[existingRow]] = await pool.execute(
                    "SELECT request_hash FROM shop_orders WHERE idempotency_key = ? LIMIT 1",
                    [order.idempotencyKey]
                );
                if (existingRow) {
                    if (existingRow.request_hash && existingRow.request_hash !== order.requestHash) {
                        return res.status(409).json({success: false, error: "Cette clé de commande a déjà été utilisée"});
                    }
                    const existing = await loadOrder(pool, "idempotency_key = ?", [order.idempotencyKey]);
                    return res.json({success: true, order: existing, replayed: true});
                }
            }
        } catch (error) {
            console.error("Shop order lookup error:", error);
            return res.status(500).json({success: false, error: "Commande indisponible"});
        }

        if (!allowOrder(req.ip || "unknown")) {
            return res.status(429).json({success: false, error: "Trop de commandes, réessayez plus tard"});
        }

        let connection;
        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            const productIds = [...order.quantities.keys()].sort((a, b) => a - b);
            const placeholders = productIds.map(() => "?").join(",");
            const [rows] = await connection.execute(
                `SELECT * FROM products WHERE id IN (${placeholders}) ORDER BY id FOR UPDATE`,
                productIds
            );
            const byId = new Map(rows.map((row) => [Number(row.id), row]));
            const reserved = await activeReservationQuantities(connection, productIds);
            const unavailable = [];
            const lines = [];
            for (const productId of productIds) {
                const quantity = order.quantities.get(productId);
                const row = byId.get(productId);
                if (!row || !isSellable(row)) {
                    unavailable.push({product_id: productId, available: 0});
                    continue;
                }
                const product = toShopProduct(row);
                const available = availableStock(product.stock, reserved.get(productId) || 0);
                if (available < quantity) {
                    unavailable.push({product_id: productId, available});
                    continue;
                }
                lines.push({
                    product_id: productId,
                    name: product.name,
                    unit_price: product.price,
                    quantity,
                    line_total: round2(product.price * quantity)
                });
            }
            if (unavailable.length > 0) {
                await connection.rollback();
                return res.status(409).json({success: false, error: "Stock insuffisant", unavailable});
            }
            const subtotal = round2(lines.reduce((sum, line) => sum + line.line_total, 0));
            const deliveryFee = deliveryFeeFor(subtotal, order.method, settings);
            // Promo code: locked FOR UPDATE so two checkouts cannot both take the last redemption.
            let promoRow = null;
            let discount = 0;
            if (order.promoCode) {
                const [promoRows] = await connection.execute(
                    "SELECT * FROM shop_promos WHERE code = ? LIMIT 1 FOR UPDATE",
                    [order.promoCode]
                );
                const promo = promoRows.length > 0 ? promoFromRow(promoRows[0]) : null;
                const status = promoStatus(promo, subtotal);
                if (!status.ok) {
                    await connection.rollback();
                    const httpStatus = status.code === "PROMO_INVALID" ? 404 : 409;
                    return res.status(httpStatus).json({
                        success: false,
                        code: status.code,
                        error: status.error,
                        ...(status.min_subtotal ? {min_subtotal: status.min_subtotal} : {})
                    });
                }
                promoRow = promoRows[0];
                discount = promoDiscount(promo, subtotal);
            }
            const total = round2(subtotal - discount + deliveryFee);
            if (!expectedQuoteMatches(order.expectedQuote, order.method, lines, subtotal, deliveryFee, total, discount)) {
                await connection.rollback();
                return res.status(409).json({
                    success: false,
                    code: "QUOTE_CHANGED",
                    error: "Le prix ou les frais de livraison ont changé. Vérifiez le nouveau total.",
                    quote: {
                        delivery_method: order.method,
                        items: lines.map((line) => ({
                            product_id: line.product_id,
                            product_name: line.name,
                            unit_price: line.unit_price,
                            quantity: line.quantity,
                            line_total: line.line_total
                        })),
                        subtotal,
                        discount,
                        delivery_fee: deliveryFee,
                        total
                    }
                });
            }
            const expiresAt = asUtcDateTime(new Date(Date.now() + settings.reservation_minutes * 60 * 1000));

            let number = orderNumber();
            let insertId = null;
            for (let attempt = 0; attempt < 5 && insertId === null; attempt++) {
                try {
                    const [result] = await connection.execute(
                        `INSERT INTO shop_orders
                         (order_number, idempotency_key, request_hash, customer_name, customer_phone, customer_email,
                          customer_id, delivery_method, city, address, notes, language, subtotal, discount, promo_code,
                          delivery_fee, total, reservation_expires_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [number, order.idempotencyKey, order.requestHash, order.name, order.phone, order.email,
                            order.customerId, order.method, order.city, order.address, order.notes, order.language, subtotal,
                            discount, order.promoCode || null, deliveryFee, total, expiresAt]
                    );
                    insertId = result.insertId;
                } catch (error) {
                    if (error.code !== "ER_DUP_ENTRY") throw error;
                    if (order.idempotencyKey && /idempotency_key/.test(error.message)) {
                        await connection.rollback();
                        const [[existingRow]] = await pool.execute(
                            "SELECT request_hash FROM shop_orders WHERE idempotency_key = ? LIMIT 1",
                            [order.idempotencyKey]
                        );
                        if (existingRow?.request_hash && existingRow.request_hash !== order.requestHash) {
                            return res.status(409).json({success: false, error: "Cette clé de commande a déjà été utilisée"});
                        }
                        const existing = await loadOrder(pool, "idempotency_key = ?", [order.idempotencyKey]);
                        return res.json({success: true, order: existing, replayed: true});
                    }
                    number = orderNumber();
                }
            }
            if (insertId === null) throw new Error("Could not allocate an order number");
            for (const line of lines) {
                await connection.execute(
                    `INSERT INTO shop_order_items (order_id, product_id, product_name, unit_price, quantity, line_total)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [insertId, line.product_id, line.name, line.unit_price, line.quantity, line.line_total]
                );
                await connection.execute(
                    `INSERT INTO shop_stock_reservations (order_id, product_id, quantity, status, expires_at)
                     VALUES (?, ?, ?, 'reserved', ?)`,
                    [insertId, line.product_id, line.quantity, expiresAt]
                );
            }
            await recordOrderEvent(connection, {
                orderId: insertId,
                type: "created",
                note: order.customerId ? "Commande passée depuis un compte client" : "Commande passée en invité"
            });
            if (promoRow && discount > 0) {
                // Count the redemption inside the same transaction: the promo row is still locked.
                await connection.execute(
                    "UPDATE shop_promos SET used_count = used_count + 1 WHERE id = ?",
                    [Number(promoRow.id)]
                );
                await connection.execute(
                    "INSERT INTO shop_promo_redemptions (promo_id, order_id, discount) VALUES (?, ?, ?)",
                    [Number(promoRow.id), insertId, discount]
                );
            }
            await connection.commit();
            catalogCache = null;
            const saved = await loadOrder(pool, "id = ?", [insertId]);
            console.log(`New online COD order ${number}: ${lines.length} line(s), ${total} MAD; hold expires ${expiresAt} UTC`);
            res.status(201).json({success: true, order: saved});

            // Announce the order after the response so a slow provider never delays checkout:
            // the customer gets a receipt message, the team gets a new-order alert. Every outcome
            // is appended to the order's audit trail; failures are logged and never rethrown.
            // publicOrder() hides contact fields, so the message copy is built from the saved request.
            announceNewOrder(pool, insertId, {
                order_number: saved.order_number,
                status: saved.status,
                customer_name: order.name,
                customer_phone: order.phone,
                customer_email: order.email,
                language: order.language,
                delivery_method: order.method,
                city: order.city,
                address: order.address,
                notes: order.notes,
                subtotal,
                discount,
                promo_code: order.promoCode || null,
                delivery_fee: deliveryFee,
                total,
                items: saved.items
            }).catch((error) => {
                console.error("New order notification error:", error.message);
            });
        } catch (error) {
            if (connection) {
                try { await connection.rollback(); } catch { /* already rolled back */ }
            }
            console.error("Shop order error:", error);
            res.status(500).json({success: false, error: "La commande n'a pas pu être enregistrée"});
        } finally {
            if (connection) connection.release();
        }
    });

    // The signed-in shopper's own orders, newest first. Guest orders are never listed here.
    /** Customer receipt message + team new-order alert, audited on the order. Never throws. */
    const announceNewOrder = async (pool, orderId, order) => {
        const outcomes = [];
        try {
            outcomes.push(...(await notifyOrderStatus(order, "created", env())));
        } catch (error) {
            console.error("Order created notification error:", error.message);
        }
        try {
            outcomes.push(...(await notifyNewOrder(order, env())));
        } catch (error) {
            console.error("Staff new-order alert error:", error.message);
        }
        for (const outcome of outcomes) {
            try {
                await recordOrderEvent(pool, {orderId, type: "notified", note: outcomeNote(outcome)});
            } catch (error) {
                console.error("Order notified event error:", error.message);
            }
        }
    };

    app.get("/api/shop/orders", async (req, res) => {
        const pool = getPool();
        try {
            const caller = await callerOf(req, res, pool);
            if (!caller) return;
            if (!allowAccountOrders(String(caller.customer.id))) {
                return res.status(429).json({success: false, error: "Trop de recherches, réessayez plus tard"});
            }
            const [orders] = await pool.execute(
                `SELECT * FROM shop_orders WHERE customer_id = ?
                 ORDER BY created_at DESC, id DESC LIMIT ${ORDERS_PER_CUSTOMER}`,
                [caller.customer.id]
            );
            const itemsByOrder = new Map();
            if (orders.length > 0) {
                const ids = orders.map((order) => Number(order.id));
                const placeholders = ids.map(() => "?").join(",");
                const [items] = await pool.execute(
                    `SELECT * FROM shop_order_items WHERE order_id IN (${placeholders}) ORDER BY id`,
                    ids
                );
                for (const item of items) {
                    const list = itemsByOrder.get(Number(item.order_id)) || [];
                    list.push(item);
                    itemsByOrder.set(Number(item.order_id), list);
                }
            }
            res.json({
                success: true,
                orders: orders.map((order) => publicOrder(order, itemsByOrder.get(Number(order.id)) || []))
            });
        } catch (error) {
            console.error("Shop account orders error:", error);
            res.status(500).json({success: false, error: "Commandes indisponibles"});
        }
    });

    app.get("/api/shop/orders/:number", async (req, res) => {
        const number = clean(req.params.number, 40).toUpperCase();
        const phone = normalisePhone(req.query.phone);
        if (!number || !phone) return res.status(400).json({success: false, error: "Numéro et téléphone requis"});
        if (!allowLookup(req.ip || "unknown")) {
            return res.status(429).json({success: false, error: "Trop de recherches, réessayez plus tard"});
        }
        try {
            const order = await loadOrder(getPool(), "order_number = ? AND customer_phone = ?", [number, phone]);
            if (!order) return res.status(404).json({success: false, error: "Commande introuvable"});
            res.json({success: true, order});
        } catch (error) {
            console.error("Shop order status error:", error);
            res.status(500).json({success: false, error: "Commande indisponible"});
        }
    });

    // A shopper cancels their own order while it is still pending. Proof of ownership is either
    // the signed-in account that placed it, or the phone number used to place it (guest orders).
    app.post("/api/shop/orders/:number/cancel", async (req, res) => {
        const number = clean(req.params.number, 40).toUpperCase();
        if (!number) return res.status(400).json({success: false, error: "Numéro de commande requis"});
        if (!allowCancel(req.ip || "unknown")) {
            return res.status(429).json({success: false, error: "Trop de demandes, réessayez plus tard"});
        }
        const pool = getPool();
        let accountId = null;
        try {
            const caller = await resolveCustomer(req, pool, env());
            if (caller.kind === "expired") {
                return res.status(401).json({
                    success: false,
                    code: "SESSION_EXPIRED",
                    error: "Session expirée, reconnectez-vous"
                });
            }
            if (caller.kind === "customer") accountId = Number(caller.customer.id);
        } catch (error) {
            console.error("Shop cancel session lookup error:", error);
            return res.status(500).json({success: false, error: "La commande n'a pas pu être annulée"});
        }
        const phone = normalisePhone(req.body?.phone);
        // An account that placed the order is identified by its token; a guest must give the phone.
        if (accountId === null && !phone) {
            return res.status(400).json({success: false, error: "Téléphone requis", field: "phone"});
        }

        let connection;
        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            // Lock the order row first: two cancel requests for the same order must not both succeed.
            const [rows] = await connection.execute(
                "SELECT * FROM shop_orders WHERE order_number = ? LIMIT 1 FOR UPDATE",
                [number]
            );
            if (rows.length === 0) {
                await connection.rollback();
                return res.status(404).json({success: false, error: "Commande introuvable"});
            }
            const order = rows[0];
            // Owned by the signed-in account behind the order, or — for an order that no account
            // has claimed yet (placed as a guest, e.g. before signing up) — by whoever proves the
            // phone it was placed with. An order attached to another account stays hidden.
            const owns =
                (accountId !== null && Number(order.customer_id) === accountId) ||
                (order.customer_id === null && phone !== null && order.customer_phone === phone);
            if (!owns) {
                await connection.rollback();
                return res.status(404).json({success: false, error: "Commande introuvable"});
            }
            if (order.status !== "pending") {
                await connection.rollback();
                const messages = {
                    confirmed: "Commande déjà confirmée : contactez-nous pour l'annuler",
                    shipped: "Commande déjà expédiée : elle ne peut plus être annulée",
                    delivered: "Commande déjà livrée : elle ne peut plus être annulée",
                    cancelled: "Commande déjà annulée"
                };
                return res.status(409).json({
                    success: false,
                    code: "NOT_CANCELLABLE",
                    error: messages[order.status] || "Cette commande ne peut plus être annulée"
                });
            }
            // Release the hold immediately: the units go back on sale, even if the expiry worker has not run.
            await connection.execute(
                "UPDATE shop_stock_reservations SET status = 'released' WHERE order_id = ? AND status = 'reserved'",
                [order.id]
            );
            await connection.execute(
                "UPDATE shop_orders SET status = 'cancelled', reservation_expires_at = NULL WHERE id = ?",
                [order.id]
            );
            await recordOrderEvent(connection, {
                orderId: order.id,
                type: "cancelled",
                note: accountId !== null ? "Annulée par le client (compte)" : "Annulée par le client (numéro de commande)"
            });
            await connection.commit();
            invalidateShopCatalog();

            // Confirm the cancellation back to the shopper on every configured channel.
            let notifications = [];
            try {
                notifications = await notifyOrderStatus(order, "cancelled", env());
                for (const outcome of notifications) {
                    await recordOrderEvent(pool, {
                        orderId: order.id,
                        type: "notified",
                        note: outcomeNote(outcome)
                    });
                }
            } catch (error) {
                console.error("Shop cancel notification error:", error.message);
            }

            const saved = await loadOrder(pool, "id = ?", [order.id]);
            res.json({
                success: true,
                order: saved,
                notifications: notifications.map((outcome) => ({
                    channel: outcome.channel,
                    ok: outcome.ok,
                    to: outcome.to,
                    reason: outcome.reason
                }))
            });
        } catch (error) {
            if (connection) {
                try {
                    await connection.rollback();
                } catch {
                    /* already rolled back */
                }
            }
            console.error("Shop order cancel error:", error);
            res.status(500).json({success: false, error: "La commande n'a pas pu être annulée"});
        } finally {
            if (connection) connection.release();
        }
    });
};

module.exports = {
    ensureShopTables,
    registerShopRoutes,
    expireShopReservations,
    activeReservationQuantities,
    availableStock,
    normalisePhone,
    normaliseOrder,
    normaliseExpectedQuote,
    expectedQuoteMatches,
    recordOrderEvent,
    claimGuestOrders,
    invalidateShopCatalog,
    asUtcDateTime,
    asUtcIso,
    ORDER_STATUSES,
    autoCancelPending,
    EXPIRY_INTERVAL_MS
};
