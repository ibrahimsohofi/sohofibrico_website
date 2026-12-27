// Resolves the signed-in customer behind an API request's bearer token.
// Shared by the account routes (session check, sign-out) and the order routes
// (orders placed while signed in are attached to the account) so both read the
// same token contract: `{typ: "customer", sub: <id>, ver: <token_version>}`.
const {verifyToken, bearerToken} = require("./authCore");

const SECRET_MIN = 32;
const EMAIL_MAX = 190;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lower-case, trimmed address that passed the basic shape check, otherwise null. */
const normaliseEmail = (value) => {
    const text = String(value ?? "").trim().toLowerCase();
    if (!text || text.length > EMAIL_MAX || !EMAIL_PATTERN.test(text)) return null;
    return text;
};

/** SHOP_AUTH_SECRET when long enough to sign with, otherwise null (accounts disabled). */
const authSecret = (env = process.env) => {
    const secret = String(env.SHOP_AUTH_SECRET ?? "").trim();
    return secret.length >= SECRET_MIN ? secret : null;
};

/** The customer row for a token, or null when the token is forged, expired, or superseded by a sign-out. */
const customerFromToken = async (pool, token, secret) => {
    const claims = verifyToken(token, secret, "customer");
    const customerId = Number(claims?.sub);
    if (!claims || !Number.isSafeInteger(customerId) || customerId <= 0) return null;
    const [rows] = await pool.execute("SELECT * FROM shop_customers WHERE id = ? LIMIT 1", [customerId]);
    const row = rows[0];
    if (!row || Number(row.token_version) !== Number(claims.ver)) return null;
    return row;
};

/**
 * Who is calling?
 *   {kind: "guest"}                 no token was sent
 *   {kind: "expired"}               a token was sent but no longer resolves (sign-out, reset, rotation)
 *   {kind: "customer", customer}    the account row
 */
const resolveCustomer = async (req, pool, env = process.env) => {
    const token = bearerToken(req);
    if (!token) return {kind: "guest"};
    const secret = authSecret(env);
    // Accounts disabled still means "this token is no good any more": the client should drop it.
    if (!secret) return {kind: "expired"};
    const customer = await customerFromToken(pool, token, secret);
    return customer ? {kind: "customer", customer} : {kind: "expired"};
};

module.exports = {
    SECRET_MIN,
    EMAIL_MAX,
    EMAIL_PATTERN,
    normaliseEmail,
    authSecret,
    customerFromToken,
    resolveCustomer
};
