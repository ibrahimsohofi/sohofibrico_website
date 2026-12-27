// Staff back office: the online-order queue and its fulfilment actions (mounted under /api/staff).
//
//   POST /api/staff/login                {email, password}         -> { success, token, staff }
//   GET  /api/staff/me                   Bearer                    -> { success, staff }
//   POST /api/staff/logout               Bearer                    -> { success }
//   GET  /api/staff/orders?status=&limit= Bearer                   -> { success, orders, counts }
//   GET  /api/staff/orders/:number       Bearer                    -> { success, order }
//   POST /api/staff/orders/:number/confirm  Bearer {note?}         -> { success, order }
//   POST /api/staff/orders/:number/ship     Bearer {note?}         -> { success, order }
//   POST /api/staff/orders/:number/deliver  Bearer {note?}         -> { success, order }
//   POST /api/staff/orders/:number/cancel   Bearer {note?}         -> { success, order }
//   POST /api/staff/orders/:number/note     Bearer {note}          -> { success, order }
//
// Lifecycle: pending -> confirmed -> shipped -> delivered, with cancel available while pending or
// confirmed. A pending order whose stock hold lapsed keeps its `pending` status (the expiry worker
// releases the units so they return to sale) unless SHOP_AUTO_CANCEL_PENDING=1 is set. Confirming
// a lapsed order re-checks availability under row locks and re-acquires the holds at once; if the
// stock is gone the action answers 409 STOCK_GONE. Confirming a live order freezes its hold (no
// expiry) so stock stays reserved until delivery.
// Delivering an order is the point where reserved units leave the shelf: the order's lines are
// subtracted from `products.remaining_stock` and the holds are marked consumed, in the same
// transaction. Cancelling or expiry marks the holds released/expired, which returns them to
// availability. Every transition appends a row to `shop_order_events` (see shopRoutes.js).
const {normaliseEmail} = require("./customerAuth");
const {createRateLimiter} = require("./authCore");
const {
    STAFF_SECRET_MIN,
    ensureStaffTables,
    normaliseStaffLogin,
    publicStaff,
    staffSecret,
    resolveStaff,
    issueStaffToken,
    hashPassword,
    verifyPassword,
    burnPasswordCheck
} = require("./staffAuth");
const {recordOrderEvent, invalidateShopCatalog, normalisePhone, asUtcDateTime, asUtcIso} = require("./shopRoutes");
const {notifyOrderStatus, outcomeNote} = require("./notify");

const LOGIN_RATE_LIMIT = {windowMs: 15 * 60 * 1000, max: 10};
const QUEUE_LIMIT_DEFAULT = 50;
const QUEUE_LIMIT_MAX = 200;
const NOTE_MAX = 500;
const SEARCH_MAX = 80;
// Actions that change what the customer is waiting for: each one notifies them.
const NOTIFYING_EVENTS = new Set(["confirmed", "shipped", "delivered", "cancelled"]);
const EVENT_TYPES = ["created", "confirmed", "shipped", "delivered", "cancelled", "expired", "note"];
// Far-future hold expiry used once staff confirm an order: the reservation must stop lapsing.
const FROZEN_HOLD_UNTIL = "9999-12-31 23:59:59";

const STATUS_LABELS = {
    pending: "En attente",
    confirmed: "Confirmée",
    shipped: "Expédiée",
    delivered: "Livrée",
    cancelled: "Annulée"
};

const cleanNote = (value) => {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    return text ? text.slice(0, NOTE_MAX) : "";
};

/** Escape LIKE wildcards so a search for "50%" or "a_b" matches literally. */
const likeTerm = (value) => `%${String(value).replace(/[!%_]/g, (char) => `!${char}`)}%`;

/**
 * WHERE fragment for the staff search box: order number, customer name, e-mail, or phone
 * (digits typed in any format). Empty string when there is nothing to search.
 */
const searchFilter = (rawQuery) => {
    const query = String(rawQuery ?? "").replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX);
    if (!query) return {query: "", sql: "", params: []};
    const term = likeTerm(query);
    const parts = [
        "order_number LIKE ? ESCAPE '!'",
        "customer_name LIKE ? ESCAPE '!'",
        "LOWER(customer_email) LIKE LOWER(?) ESCAPE '!'"
    ];
    const params = [term, term, term];
    const digits = query.replace(/\D/g, "");
    if (digits.length >= 3) {
        parts.push("customer_phone LIKE ? ESCAPE '!'");
        params.push(likeTerm(digits));
    }
    const phone = normalisePhone(query);
    if (phone) {
        parts.push("customer_phone = ?");
        params.push(phone);
    }
    return {query, sql: `(${parts.join(" OR ")})`, params};
};

const asIso = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    return asUtcIso(value);
};

/** Order summary used by the queue list. Contact details are shaped like the customer API's. */
const staffOrderSummary = (order, itemCount = 0) => ({
    order_number: order.order_number,
    status: order.status,
    created_at: asIso(order.created_at),
    updated_at: asIso(order.updated_at),
    reservation_expires_at: asIso(order.reservation_expires_at),
    customer: {
        id: order.customer_id === null || order.customer_id === undefined ? null : Number(order.customer_id),
        name: order.customer_name,
        phone: order.customer_phone,
        email: order.customer_email || null
    },
    delivery: {method: order.delivery_method, city: order.city || null, address: order.address || null},
    payment_method: order.payment_method,
    language: order.language,
    notes: order.notes || null,
    subtotal: Number(order.subtotal),
    delivery_fee: Number(order.delivery_fee),
    total: Number(order.total),
    items_count: Number(itemCount) || 0
});

const eventShape = (row) => ({
    id: Number(row.id),
    type: row.type,
    note: row.note || null,
    actor_id: row.actor_id === null || row.actor_id === undefined ? null : Number(row.actor_id),
    actor_name: row.actor_name || null,
    created_at: asIso(row.created_at)
});

/**
 * @param {import("express").Express} app
 * @param {() => import("mysql2/promise").Pool} getPool
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
const registerStaffRoutes = (app, getPool, options = {}) => {
    const env = () => options.env ?? process.env;
    const allowLogin = createRateLimiter(LOGIN_RATE_LIMIT);

    /**
     * Resolve the caller as an active staff member. Answers 503 when no staff secret is
     * configured, 401 otherwise, and returns the row when the request may continue.
     */
    const guard = async (req, res) => {
        if (!staffSecret(env())) {
            res.status(503).json({success: false, error: "Espace équipe indisponible"});
            return null;
        }
        const staff = await resolveStaff(req, getPool(), env());
        if (!staff) {
            res.status(401).json({success: false, code: "STAFF_SESSION", error: "Session équipe expirée"});
            return null;
        }
        return staff;
    };

    /** Full order (items + audit trail) for the detail view. Works inside or outside a transaction. */
    const loadDetail = async (executor, where, params) => {
        const [orders] = await executor.execute(`SELECT * FROM shop_orders WHERE ${where} LIMIT 1`, params);
        if (orders.length === 0) return null;
        const row = orders[0];
        const [items] = await executor.execute(
            "SELECT * FROM shop_order_items WHERE order_id = ? ORDER BY id",
            [row.id]
        );
        const [events] = await executor.execute(
            "SELECT * FROM shop_order_events WHERE order_id = ? ORDER BY id",
            [row.id]
        );
        return {
            ...staffOrderSummary(row, items.length),
            id: Number(row.id),
            items: items.map((item) => ({
                product_id: Number(item.product_id),
                name: item.product_name,
                unit_price: Number(item.unit_price),
                quantity: Number(item.quantity),
                line_total: Number(item.line_total)
            })),
            events: events.map(eventShape)
        };
    };

    app.post("/api/staff/login", async (req, res) => {
        const secret = staffSecret(env());
        if (!secret) return res.status(503).json({success: false, error: "Espace équipe indisponible"});
        const attempted = normaliseEmail(req.body?.email) || String(req.body?.email ?? "").trim().toLowerCase();
        const limiterKey = `${req.ip || "unknown"}|${attempted}`;
        if (!allowLogin(limiterKey)) {
            return res.status(429).json({success: false, error: "Trop de tentatives, réessayez plus tard"});
        }
        const parsed = normaliseStaffLogin(req.body);
        if (parsed.error) return res.status(400).json({success: false, error: parsed.error, field: parsed.field});
        const {email, password} = parsed.value;
        try {
            const [rows] = await getPool().execute("SELECT * FROM shop_staff_users WHERE email = ? LIMIT 1", [email]);
            const row = rows[0];
            if (!row || !Number(row.is_active)) {
                // Same scrypt cost as a real check so unknown / disabled accounts leak no timing.
                await burnPasswordCheck(password);
                return res.status(401).json({success: false, error: "E-mail ou mot de passe incorrect", field: "password"});
            }
            if (!(await verifyPassword(password, row.password_hash))) {
                return res.status(401).json({success: false, error: "E-mail ou mot de passe incorrect", field: "password"});
            }
            allowLogin.reset(limiterKey);
            await getPool().execute("UPDATE shop_staff_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?", [row.id]);
            res.json({success: true, token: issueStaffToken(row, secret), staff: publicStaff(row)});
        } catch (error) {
            console.error("Staff login error:", error);
            res.status(500).json({success: false, error: "Connexion momentanément indisponible"});
        }
    });

    app.get("/api/staff/me", async (req, res) => {
        try {
            const staff = await guard(req, res);
            if (!staff) return;
            res.json({success: true, staff: publicStaff(staff)});
        } catch (error) {
            console.error("Staff session error:", error);
            res.status(500).json({success: false, error: "Session indisponible"});
        }
    });

    app.post("/api/staff/logout", async (req, res) => {
        try {
            const staff = await guard(req, res);
            if (!staff) return;
            await getPool().execute(
                "UPDATE shop_staff_users SET token_version = token_version + 1 WHERE id = ?",
                [staff.id]
            );
            res.json({success: true});
        } catch (error) {
            console.error("Staff logout error:", error);
            res.status(500).json({success: false, error: "Déconnexion momentanément indisponible"});
        }
    });

    app.get("/api/staff/orders", async (req, res) => {
        try {
            const staff = await guard(req, res);
            if (!staff) return;
            const wanted = String(req.query.status || "queue").toLowerCase();
            const limit = Math.min(
                QUEUE_LIMIT_MAX,
                Math.max(1, Math.trunc(Number(req.query.limit)) || QUEUE_LIMIT_DEFAULT)
            );
            const pool = getPool();
            // The queue is what still needs packing: pending, confirmed and shipped orders.
            const queueStatuses = ["pending", "confirmed", "shipped"];
            const search = searchFilter(req.query.q);
            const conditions = [];
            const params = [];
            // A search from the queue tab spans every status (an order number is usually looked up
            // after it was delivered); a specific status tab keeps its filter while searching.
            if (wanted === "queue" && !search.query) {
                conditions.push("status IN ('pending','confirmed','shipped')");
            } else if (wanted === "all" || (wanted === "queue" && search.query)) {
                // no status condition
            } else if (STATUS_LABELS[wanted]) {
                conditions.push("status = ?");
                params.push(wanted);
            } else {
                return res.status(400).json({success: false, error: "Filtre inconnu", field: "status"});
            }
            if (search.sql) {
                conditions.push(search.sql);
                params.push(...search.params);
            }
            const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
            const order = search.query
                ? "ORDER BY o.created_at DESC, o.id DESC"
                : "ORDER BY (o.status = 'pending') DESC, o.created_at ASC, o.id ASC";
            const [orders] = await pool.execute(
                `SELECT o.*, (SELECT COUNT(*) FROM shop_order_items i WHERE i.order_id = o.id) AS items_count
                 FROM shop_orders o ${where}
                 ${order}
                 LIMIT ${limit}`,
                params
            );
            const [countRows] = await pool.execute(
                "SELECT status, COUNT(*) AS total FROM shop_orders GROUP BY status"
            );
            const byStatus = Object.fromEntries([...queueStatuses, "delivered", "cancelled"].map((s) => [s, 0]));
            for (const row of countRows) byStatus[row.status] = Number(row.total);
            const counts = {
                ...byStatus,
                queue: queueStatuses.reduce((sum, status) => sum + byStatus[status], 0),
                all: [...queueStatuses, "delivered", "cancelled"].reduce((sum, status) => sum + byStatus[status], 0)
            };
            res.json({
                success: true,
                orders: orders.map((summary) => staffOrderSummary(summary, summary.items_count)),
                counts,
                statuses: queueStatuses,
                query: search.query,
                matched: orders.length
            });
        } catch (error) {
            console.error("Staff queue error:", error);
            res.status(500).json({success: false, error: "File des commandes indisponible"});
        }
    });

    app.get("/api/staff/orders/:number", async (req, res) => {
        try {
            const staff = await guard(req, res);
            if (!staff) return;
            const number = String(req.params.number || "").trim().toUpperCase().slice(0, 40);
            const detail = number ? await loadDetail(getPool(), "order_number = ?", [number]) : null;
            if (!detail) return res.status(404).json({success: false, error: "Commande introuvable"});
            res.json({success: true, order: detail});
        } catch (error) {
            console.error("Staff order detail error:", error);
            res.status(500).json({success: false, error: "Commande indisponible"});
        }
    });

    /**
     * Shared plumbing of the fulfilment actions: guard, lock the order, check the current
     * status, run the action inside the transaction, record the event, then return the detail.
     *
     * @param {string} action confirm | ship | deliver | cancel
     */
    const transition = (action) => async (req, res) => {
        let staff;
        try {
            staff = await guard(req, res);
        } catch (error) {
            console.error("Staff guard error:", error);
            return res.status(500).json({success: false, error: "Commande indisponible"});
        }
        if (!staff) return;
        const number = String(req.params.number || "").trim().toUpperCase().slice(0, 40);
        const note = cleanNote(req.body?.note);
        const pool = getPool();
        let connection;
        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            const [orders] = await connection.execute(
                "SELECT * FROM shop_orders WHERE order_number = ? LIMIT 1 FOR UPDATE",
                [number]
            );
            if (orders.length === 0) {
                await connection.rollback();
                return res.status(404).json({success: false, error: "Commande introuvable"});
            }
            const order = orders[0];
            // Action name -> audit event type (the ENUM stores past-tense event names).
            const eventType = {confirm: "confirmed", ship: "shipped", deliver: "delivered", cancel: "cancelled"}[action];
            const event = {orderId: order.id, type: eventType, note: note || null, actorId: Number(staff.id), actorName: staff.name};
            // Free-text the transition itself adds to the audit note (e.g. a re-acquired hold).
            let autoNote = null;

            if (action === "confirm") {
                if (order.status !== "pending") {
                    await connection.rollback();
                    return res.status(409).json({success: false, error: "Cette commande n'est plus en attente"});
                }
                const [[expiry]] = await connection.execute(
                    "SELECT (reservation_expires_at IS NULL OR reservation_expires_at > UTC_TIMESTAMP()) AS ok FROM shop_orders WHERE id = ?",
                    [order.id]
                );
                const holdAlive = Number(expiry.ok) === 1;
                const [items] = await connection.execute(
                    "SELECT product_id, quantity FROM shop_order_items WHERE order_id = ? ORDER BY product_id",
                    [order.id]
                );
                // Units needed per product, in ascending product id order.
                const wanted = new Map();
                for (const item of items) {
                    const id = Number(item.product_id);
                    wanted.set(id, (wanted.get(id) || 0) + Number(item.quantity));
                }

                if (holdAlive) {
                    // Freeze the hold: confirmed orders keep their units until delivered or cancelled.
                    await connection.execute(
                        "UPDATE shop_stock_reservations SET expires_at = ? WHERE order_id = ? AND status = 'reserved'",
                        [FROZEN_HOLD_UNTIL, order.id]
                    );
                } else {
                    // The hold lapsed and its units went back on sale (the expiry worker releases them
                    // but keeps the order pending). Confirm only if every line is still available:
                    // lock the product rows in ascending id order, exactly like checkout does.
                    const productIds = [...wanted.keys()].sort((a, b) => a - b);
                    const unavailable = [];
                    if (productIds.length > 0) {
                        const marks = productIds.map(() => "?").join(",");
                        const [products] = await connection.execute(
                            `SELECT id, remaining_stock FROM products WHERE id IN (${marks}) ORDER BY id FOR UPDATE`,
                            productIds
                        );
                        const stockById = new Map(products.map((row) => [Number(row.id), Number(row.remaining_stock) || 0]));
                        // Units held by other live orders: running pending holds + frozen confirmed ones.
                        const [reservedRows] = await connection.execute(
                            `SELECT product_id, SUM(quantity) AS reserved FROM shop_stock_reservations
                             WHERE product_id IN (${marks}) AND status = 'reserved' AND expires_at > UTC_TIMESTAMP()
                               AND order_id <> ?
                             GROUP BY product_id`,
                            [...productIds, order.id]
                        );
                        const reservedByOthers = new Map(
                            reservedRows.map((row) => [Number(row.product_id), Number(row.reserved) || 0])
                        );
                        for (const [id, quantity] of wanted) {
                            const available = Math.max(0, (stockById.get(id) || 0) - (reservedByOthers.get(id) || 0));
                            if (available < quantity) {
                                unavailable.push({product_id: id, requested: quantity, available});
                            }
                        }
                    }
                    if (unavailable.length > 0) {
                        await connection.rollback();
                        return res.status(409).json({
                            success: false,
                            code: "STOCK_GONE",
                            error: "Stock insuffisant : la réservation a expiré et certains articles ne sont plus disponibles",
                            unavailable
                        });
                    }
                    // Re-acquire the units as frozen holds so nothing else can take them.
                    await connection.execute("DELETE FROM shop_stock_reservations WHERE order_id = ?", [order.id]);
                    for (const [productId, quantity] of wanted) {
                        await connection.execute(
                            `INSERT INTO shop_stock_reservations (order_id, product_id, quantity, status, expires_at)
                             VALUES (?, ?, ?, 'reserved', ?)`,
                            [order.id, productId, quantity, FROZEN_HOLD_UNTIL]
                        );
                    }
                    autoNote = "Réservation expirée : stock revérifié et bloqué à nouveau";
                }
                await connection.execute(
                    "UPDATE shop_orders SET status = 'confirmed', reservation_expires_at = NULL WHERE id = ?",
                    [order.id]
                );
            } else if (action === "ship") {
                if (order.status !== "confirmed") {
                    await connection.rollback();
                    return res.status(409).json({success: false, error: "Seule une commande confirmée peut être expédiée"});
                }
                await connection.execute("UPDATE shop_orders SET status = 'shipped' WHERE id = ?", [order.id]);
            } else if (action === "deliver") {
                if (order.status !== "shipped" && order.status !== "confirmed") {
                    await connection.rollback();
                    return res.status(409).json({
                        success: false,
                        error: "Seule une commande confirmée ou expédiée peut être livrée"
                    });
                }
                // The reserved units physically leave: subtract them from on-hand stock once.
                // Reserved rows are locked in ascending product id order, like checkout does.
                const [items] = await connection.execute(
                    "SELECT product_id, quantity FROM shop_order_items WHERE order_id = ? ORDER BY product_id FOR UPDATE",
                    [order.id]
                );
                for (const item of items) {
                    await connection.execute(
                        "UPDATE products SET remaining_stock = GREATEST(0, remaining_stock - ?) WHERE id = ?",
                        [Number(item.quantity), Number(item.product_id)]
                    );
                }
                await connection.execute(
                    "UPDATE shop_stock_reservations SET status = 'consumed' WHERE order_id = ? AND status = 'reserved'",
                    [order.id]
                );
                await connection.execute(
                    "UPDATE shop_orders SET status = 'delivered', reservation_expires_at = NULL WHERE id = ?",
                    [order.id]
                );
            } else if (action === "cancel") {
                if (order.status !== "pending" && order.status !== "confirmed") {
                    await connection.rollback();
                    return res.status(409).json({
                        success: false,
                        error: "Une commande expédiée ou livrée ne peut plus être annulée"
                    });
                }
                await connection.execute(
                    "UPDATE shop_stock_reservations SET status = 'released' WHERE order_id = ? AND status = 'reserved'",
                    [order.id]
                );
                await connection.execute(
                    "UPDATE shop_orders SET status = 'cancelled', reservation_expires_at = NULL WHERE id = ?",
                    [order.id]
                );
            } else {
                await connection.rollback();
                return res.status(400).json({success: false, error: "Action inconnue"});
            }

            event.note = [note, autoNote].filter(Boolean).join(" — ") || null;
            await recordOrderEvent(connection, event);
            await connection.commit();
            // Any stock change (deliver) or status change can alter what the storefront shows.
            invalidateShopCatalog();

            // Tell the customer their order moved on (e-mail and/or WhatsApp when configured).
            // Delivery happens after the commit: a slow or failing provider never undoes the action,
            // and every attempt is written into the audit trail so staff can see what went out.
            let notifications = [];
            if (NOTIFYING_EVENTS.has(eventType)) {
                try {
                    notifications = await notifyOrderStatus(order, eventType, env());
                    for (const outcome of notifications) {
                        await recordOrderEvent(pool, {
                            orderId: order.id,
                            type: "notified",
                            note: outcomeNote(outcome),
                            actorId: Number(staff.id),
                            actorName: staff.name
                        });
                    }
                } catch (error) {
                    console.error("Order status notification error:", error.message);
                }
            }

            const detail = await loadDetail(pool, "id = ?", [order.id]);
            res.json({
                success: true,
                order: detail,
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
            console.error(`Staff order ${action} error:`, error);
            res.status(500).json({success: false, error: "La commande n'a pas pu être mise à jour"});
        } finally {
            if (connection) connection.release();
        }
    };

    app.post("/api/staff/orders/:number/confirm", transition("confirm"));
    app.post("/api/staff/orders/:number/ship", transition("ship"));
    app.post("/api/staff/orders/:number/deliver", transition("deliver"));
    app.post("/api/staff/orders/:number/cancel", transition("cancel"));

    app.post("/api/staff/orders/:number/note", async (req, res) => {
        let staff;
        try {
            staff = await guard(req, res);
        } catch (error) {
            console.error("Staff guard error:", error);
            return res.status(500).json({success: false, error: "Commande indisponible"});
        }
        if (!staff) return;
        const number = String(req.params.number || "").trim().toUpperCase().slice(0, 40);
        const note = cleanNote(req.body?.note);
        if (note.length < 2) return res.status(400).json({success: false, error: "Note vide", field: "note"});
        try {
            const pool = getPool();
            const [orders] = await pool.execute("SELECT id FROM shop_orders WHERE order_number = ? LIMIT 1", [number]);
            if (orders.length === 0) return res.status(404).json({success: false, error: "Commande introuvable"});
            await recordOrderEvent(pool, {
                orderId: orders[0].id,
                type: "note",
                note,
                actorId: Number(staff.id),
                actorName: staff.name
            });
            const detail = await loadDetail(pool, "id = ?", [orders[0].id]);
            res.json({success: true, order: detail});
        } catch (error) {
            console.error("Staff order note error:", error);
            res.status(500).json({success: false, error: "Note non enregistrée"});
        }
    });
};

module.exports = {
    registerStaffRoutes,
    ensureStaffTables,
    staffOrderSummary,
    searchFilter,
    EVENT_TYPES,
    STATUS_LABELS,
    FROZEN_HOLD_UNTIL,
    STAFF_SECRET_MIN,
    hashPassword
};
