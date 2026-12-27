// Customer accounts for the storefront: sign-up, sign-in, session check and sign-out.
//
//   POST /api/shop/auth/signup  {name, email, phone?, password}  -> { success, token, user }
//   POST /api/shop/auth/login   {email, password}                -> { success, token, user }
//   GET  /api/shop/auth/me      Authorization: Bearer <token>    -> { success, user }
//   POST /api/shop/auth/logout  Authorization: Bearer <token>    -> { success }
//
// Passwords are scrypt hashes and bearer tokens are HMAC-SHA256 strings (see authCore.js).
// Tokens carry the account's `token_version`; signing out bumps it, which revokes every
// token issued for that account before the sign-out (the client also drops its own copy).
// Requires SHOP_AUTH_SECRET (32+ characters); without it every route answers 503 so the
// storefront can fall back to static browsing.
const {
    hashPassword,
    verifyPassword,
    burnPasswordCheck,
    passwordProblem,
    signToken,
    verifyToken,
    bearerToken,
    createRateLimiter,
    PASSWORD_MIN,
    PASSWORD_MAX
} = require("./authCore");
const {normalisePhone} = require("./shopRoutes");

const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const SIGNUP_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 7};
const LOGIN_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 10};
const NAME_MAX = 160;
const EMAIL_MAX = 190;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SECRET_MIN = 32;

const PASSWORD_MESSAGES = {
    PASSWORD_REQUIRED: "Mot de passe requis",
    PASSWORD_TOO_SHORT: `Mot de passe trop court (${PASSWORD_MIN} caractères minimum)`,
    PASSWORD_TOO_LONG: `Mot de passe trop long (${PASSWORD_MAX} caractères maximum)`
};

const ensureAuthTables = async (pool) => {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_customers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        email VARCHAR(190) NOT NULL,
        phone VARCHAR(20) NULL,
        password_hash VARCHAR(255) NOT NULL,
        token_version INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_shop_customers_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
};

const clean = (value, max) => {
    const text = String(value ?? "").trim().replace(/\s+/g, " ");
    return text ? text.slice(0, max) : "";
};

/** Lower-case, trimmed address that passed the basic shape check, otherwise null. */
const normaliseEmail = (value) => {
    const text = String(value ?? "").trim().toLowerCase();
    if (!text || text.length > EMAIL_MAX || !EMAIL_PATTERN.test(text)) return null;
    return text;
};

/** Public shape of a customer row: never includes the password hash or token version. */
const publicCustomer = (row) => ({
    id: Number(row.id),
    name: row.name,
    email: row.email,
    phone: row.phone || null,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at || null
});

/** Validate + normalise a sign-up body. Returns { error, field } or { value }. */
const normaliseSignup = (body = {}) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {error: "Requête invalide", field: "body"};
    const name = clean(body.name, NAME_MAX);
    if (name.length < 2) return {error: "Nom requis", field: "name"};
    const email = normaliseEmail(body.email);
    if (!email) return {error: "E-mail invalide", field: "email"};
    const phoneText = String(body.phone ?? "").trim();
    const phone = phoneText ? normalisePhone(phoneText) : null;
    if (phoneText && !phone) return {error: "Numéro de téléphone invalide", field: "phone"};
    const problem = passwordProblem(body.password);
    if (problem) return {error: PASSWORD_MESSAGES[problem] || "Mot de passe invalide", field: "password"};
    return {value: {name, email, phone, password: body.password}};
};

/**
 * Validate + normalise a sign-in body. Password rules are not enforced beyond presence and
 * an upper bound: a wrong password must always look the same (401), never a validation error.
 */
const normaliseLogin = (body = {}) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {error: "Requête invalide", field: "body"};
    const email = normaliseEmail(body.email);
    if (!email) return {error: "E-mail invalide", field: "email"};
    if (typeof body.password !== "string" || body.password.length === 0) {
        return {error: PASSWORD_MESSAGES.PASSWORD_REQUIRED, field: "password"};
    }
    if (body.password.length > PASSWORD_MAX) {
        return {error: PASSWORD_MESSAGES.PASSWORD_TOO_LONG, field: "password"};
    }
    return {value: {email, password: body.password}};
};

const issueToken = (customer, secret) =>
    signToken(
        {typ: "customer", sub: Number(customer.id), ver: Number(customer.token_version) || 1},
        secret,
        TOKEN_TTL_SECONDS
    );

/**
 * @param {import("express").Express} app
 * @param {() => import("mysql2/promise").Pool} getPool
 * @param {{ secret?: string }} [options] token signing secret, defaults to SHOP_AUTH_SECRET
 */
const registerAuthRoutes = (app, getPool, options = {}) => {
    const allowSignup = createRateLimiter(SIGNUP_RATE_LIMIT);
    const allowLogin = createRateLimiter(LOGIN_RATE_LIMIT);

    const secretOf = () => String(options.secret ?? process.env.SHOP_AUTH_SECRET ?? "").trim();
    const usableSecret = () => {
        const secret = secretOf();
        return secret.length >= SECRET_MIN ? secret : null;
    };
    const disabled = (res) => res.status(503).json({success: false, error: "Comptes clients indisponibles"});
    const limited = (res) => res.status(429).json({success: false, error: "Trop de tentatives, réessayez plus tard"});

    app.post("/api/shop/auth/signup", async (req, res) => {
        const secret = usableSecret();
        if (!secret) return disabled(res);
        if (!allowSignup(req.ip || "unknown")) return limited(res);
        const parsed = normaliseSignup(req.body);
        if (parsed.error) return res.status(400).json({success: false, error: parsed.error, field: parsed.field});
        const {name, email, phone, password} = parsed.value;
        try {
            const passwordHash = await hashPassword(password);
            let insertId;
            try {
                const [result] = await getPool().execute(
                    "INSERT INTO shop_customers (name, email, phone, password_hash) VALUES (?, ?, ?, ?)",
                    [name, email, phone, passwordHash]
                );
                insertId = result.insertId;
            } catch (error) {
                if (error.code === "ER_DUP_ENTRY") {
                    return res.status(409).json({
                        success: false,
                        error: "Un compte existe déjà avec cet e-mail",
                        field: "email"
                    });
                }
                throw error;
            }
            const created = {id: insertId, name, email, phone, token_version: 1, created_at: new Date()};
            res.status(201).json({success: true, token: issueToken(created, secret), user: publicCustomer(created)});
        } catch (error) {
            console.error("Shop signup error:", error);
            res.status(500).json({success: false, error: "Le compte n'a pas pu être créé"});
        }
    });

    app.post("/api/shop/auth/login", async (req, res) => {
        const secret = usableSecret();
        if (!secret) return disabled(res);
        const attemptedEmail = normaliseEmail(req.body?.email) || clean(req.body?.email, EMAIL_MAX).toLowerCase();
        const limiterKey = `${req.ip || "unknown"}|${attemptedEmail}`;
        if (!allowLogin(limiterKey)) return limited(res);
        const parsed = normaliseLogin(req.body);
        if (parsed.error) return res.status(400).json({success: false, error: parsed.error, field: parsed.field});
        const {email, password} = parsed.value;
        try {
            const [rows] = await getPool().execute("SELECT * FROM shop_customers WHERE email = ? LIMIT 1", [email]);
            const row = rows[0];
            if (!row) {
                // Same scrypt cost as a real check, so unknown addresses take no less time.
                await burnPasswordCheck(password);
                return res.status(401).json({
                    success: false,
                    error: "E-mail ou mot de passe incorrect",
                    field: "password"
                });
            }
            const matches = await verifyPassword(password, row.password_hash);
            if (!matches) {
                return res.status(401).json({
                    success: false,
                    error: "E-mail ou mot de passe incorrect",
                    field: "password"
                });
            }
            allowLogin.reset(limiterKey);
            res.json({success: true, token: issueToken(row, secret), user: publicCustomer(row)});
        } catch (error) {
            console.error("Shop login error:", error);
            res.status(500).json({success: false, error: "Connexion momentanément indisponible"});
        }
    });

    app.get("/api/shop/auth/me", async (req, res) => {
        const secret = usableSecret();
        if (!secret) return disabled(res);
        const claims = verifyToken(bearerToken(req), secret, "customer");
        const customerId = Number(claims?.sub);
        if (!claims || !Number.isSafeInteger(customerId) || customerId <= 0) {
            return res.status(401).json({success: false, error: "Session expirée, reconnectez-vous"});
        }
        try {
            const [rows] = await getPool().execute("SELECT * FROM shop_customers WHERE id = ? LIMIT 1", [customerId]);
            const row = rows[0];
            if (!row || Number(row.token_version) !== Number(claims.ver)) {
                return res.status(401).json({success: false, error: "Session expirée, reconnectez-vous"});
            }
            res.json({success: true, user: publicCustomer(row)});
        } catch (error) {
            console.error("Shop session lookup error:", error);
            res.status(500).json({success: false, error: "Session indisponible"});
        }
    });

    app.post("/api/shop/auth/logout", async (req, res) => {
        const secret = usableSecret();
        if (!secret) return disabled(res);
        const claims = verifyToken(bearerToken(req), secret, "customer");
        const customerId = Number(claims?.sub);
        // Nothing to revoke (missing, invalid, or expired token): the client is already signed out.
        if (!claims || !Number.isSafeInteger(customerId) || customerId <= 0) return res.json({success: true});
        try {
            await getPool().execute(
                "UPDATE shop_customers SET token_version = token_version + 1 WHERE id = ?",
                [customerId]
            );
            res.json({success: true});
        } catch (error) {
            console.error("Shop logout error:", error);
            res.status(500).json({success: false, error: "Déconnexion momentanément indisponible"});
        }
    });
};

module.exports = {
    ensureAuthTables,
    registerAuthRoutes,
    normaliseSignup,
    normaliseLogin,
    normaliseEmail,
    publicCustomer,
    PASSWORD_MESSAGES,
    TOKEN_TTL_SECONDS,
    SECRET_MIN
};
