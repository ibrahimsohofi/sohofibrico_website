// Back-in-stock alerts ("prévenez-moi quand il revient").
//
// A shopper leaves an e-mail and/or a Moroccan phone number for an out-of-stock product
// (POST /api/shop/stock-alerts, table `shop_stock_alerts`, migration 0005). The API's 30-second
// worker calls notifyStockAlerts(): every pending alert whose product has at least one unit free
// to sell (on-hand minus live reservations) is sent on each configured channel, then marked sent.
// A failing provider keeps the alert pending for up to MAX_ATTEMPTS passes, then cancels it.
// Alerts older than STOCK_ALERT_TTL_DAYS are cancelled so stale requests don't linger.
const {EMAIL_PATTERN, normaliseEmail} = require("./customerAuth");
const {normalisePhone} = require("./phone");
const {notifyStockAlert, emailConfigured, whatsappConfigured} = require("./notify");

const MAX_ATTEMPTS = 3;
const STOCK_ALERT_TTL_DAYS = 60;
const STOCK_ALERT_BATCH = 100;
const STOCK_ALERT_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 12};

const cleanText = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Validate the POST /api/shop/stock-alerts body.
 * At least one contact is required; a malformed one is rejected instead of silently dropped.
 * @returns {{value: {productId: number, email: string|null, phone: string|null, language: "fr"|"ar"}} | {error: string, field?: string}}
 */
const normaliseStockAlert = (body = {}) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {error: "Demande invalide", field: "body"};
    const productId = Number(body.product_id);
    if (!Number.isSafeInteger(productId) || productId <= 0) return {error: "Produit invalide", field: "product_id"};
    const rawEmail = cleanText(body.email, 160);
    const rawPhone = cleanText(body.phone, 40);
    if (!rawEmail && !rawPhone) return {error: "E-mail ou téléphone requis", field: "email"};
    const email = rawEmail ? normaliseEmail(rawEmail) : null;
    if (rawEmail && (!email || !EMAIL_PATTERN.test(email))) return {error: "E-mail invalide", field: "email"};
    const phone = rawPhone ? normalisePhone(rawPhone) : null;
    if (rawPhone && !phone) return {error: "Numéro de téléphone invalide", field: "phone"};
    return {
        value: {
            productId,
            email: email || null,
            phone: phone || null,
            language: body.language === "ar" ? "ar" : "fr"
        }
    };
};

/** SQL: free-to-sell units for a product, excluding holds that have lapsed. */
const AVAILABLE_SQL = `GREATEST(0, p.remaining_stock - COALESCE((
    SELECT SUM(r.quantity) FROM shop_stock_reservations r
    WHERE r.product_id = p.id AND r.status = 'reserved' AND r.expires_at > UTC_TIMESTAMP()
), 0))`;

/**
 * Send every due back-in-stock alert and update their rows. Never throws for provider failures.
 * @param {import("mysql2/promise").Pool} pool
 * @param {object} [env]
 * @returns {Promise<{checked: number, sent: number, failed: number, cancelled: number}>}
 */
const notifyStockAlerts = async (pool, env = process.env) => {
    const summary = {checked: 0, sent: 0, failed: 0, cancelled: 0};
    // Without any provider there is nothing to send on: leave the alerts pending (no attempt is
    // consumed) so they go out as soon as a channel is configured. `bun run preflight` warns
    // about the missing channel before launch.
    if (!emailConfigured(env) && !whatsappConfigured(env)) return summary;
    const [rows] = await pool.execute(
        `SELECT a.id AS alert_id, a.product_id, a.email, a.phone, a.language, a.attempts,
                p.*, ${AVAILABLE_SQL} AS available
         FROM shop_stock_alerts a
         JOIN products p ON p.id = a.product_id
         WHERE a.status = 'pending' AND p.is_active = 1
         ORDER BY a.id
         LIMIT ?`,
        [STOCK_ALERT_BATCH]
    );
    for (const row of rows) {
        summary.checked += 1;
        if (Number(row.available) < 1) continue;
        const alert = {id: Number(row.alert_id), email: row.email || null, phone: row.phone || null, language: row.language};
        const product = {
            id: Number(row.product_id),
            name: cleanText(row.name_fr || row.name || `#${row.product_id}`, 160) || `#${row.product_id}`,
            name_ar: row.name_ar ? cleanText(row.name_ar, 160) : undefined,
            price: Number(row.selling_price) || 0
        };
        let outcomes = [];
        try {
            outcomes = await notifyStockAlert(alert, product, env);
        } catch (error) {
            console.error("Stock alert notification error:", error.message);
        }
        const delivered = outcomes.some((outcome) => outcome.ok);
        if (delivered) {
            // One successful channel is enough: the shopper has been told.
            await pool.execute(
                "UPDATE shop_stock_alerts SET status = 'sent', notified_at = UTC_TIMESTAMP(), attempts = attempts + 1 WHERE id = ?",
                [alert.id]
            );
            summary.sent += 1;
            continue;
        }
        summary.failed += 1;
        const attempts = Number(row.attempts || 0) + 1;
        if (attempts >= MAX_ATTEMPTS) {
            await pool.execute("UPDATE shop_stock_alerts SET status = 'cancelled', attempts = ? WHERE id = ?", [
                attempts,
                alert.id
            ]);
            summary.cancelled += 1;
        } else {
            await pool.execute("UPDATE shop_stock_alerts SET attempts = ? WHERE id = ?", [attempts, alert.id]);
        }
    }
    // Stale requests: a product that never returns within the TTL stops being watched.
    const [expired] = await pool.execute(
        `UPDATE shop_stock_alerts
         SET status = 'cancelled'
         WHERE status = 'pending' AND created_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)`,
        [STOCK_ALERT_TTL_DAYS]
    );
    summary.cancelled += Number(expired?.affectedRows || 0);
    return summary;
};

module.exports = {
    MAX_ATTEMPTS,
    STOCK_ALERT_TTL_DAYS,
    STOCK_ALERT_RATE_LIMIT,
    normaliseStockAlert,
    notifyStockAlerts,
    AVAILABLE_SQL
};
