// Customer accounts for the storefront: sign-up, sign-in, session check, sign-out,
// and the password-reset link flow.
//
//   POST /api/shop/auth/signup  {name, email, phone?, password}  -> { success, token, user }
//   POST /api/shop/auth/login   {email, password}                -> { success, token, user }
//   GET  /api/shop/auth/me      Authorization: Bearer <token>    -> { success, user }
//   POST /api/shop/auth/logout  Authorization: Bearer <token>    -> { success }
//   POST /api/shop/auth/forgot  {email}                          -> { success, delivery }
//   POST /api/shop/auth/reset   {token, password}                -> { success }
//
// Passwords are scrypt hashes and bearer tokens are HMAC-SHA256 strings (see authCore.js).
// Tokens carry the account's `token_version`; signing out or resetting the password bumps it,
// which revokes every token issued before that point.
//
// Reset links are single-use, expire after SHOP_RESET_TTL_MINUTES (default 30) and are stored
// as SHA-256 hashes. They are delivered through SHOP_RESET_WEBHOOK_URL (any gateway that turns
// a JSON payload into an e-mail, SMS or WhatsApp message); without it the link is written to
// the server log so local development still works.
//
// Requires SHOP_AUTH_SECRET (32+ characters); without it every route answers 503 so the
// storefront can fall back to static browsing.
const {randomBytes, createHash} = require("node:crypto");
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
const {SECRET_MIN, EMAIL_MAX, normaliseEmail, authSecret, customerFromToken} = require("./customerAuth");
const {claimGuestOrders, normalisePhone} = require("./shopRoutes");

const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const SIGNUP_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 7};
const LOGIN_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 10};
const FORGOT_IP_RATE_LIMIT = {windowMs: 10 * 60 * 1000, max: 10};
const FORGOT_EMAIL_RATE_LIMIT = {windowMs: 15 * 60 * 1000, max: 3};
const RESET_RATE_LIMIT = {windowMs: 15 * 60 * 1000, max: 10};
const NAME_MAX = 160;
const RESET_TOKEN_MAX = 200;
const RESET_TTL_DEFAULT_MINUTES = 30;
const RESET_TTL_MIN_MINUTES = 5;
const RESET_TTL_MAX_MINUTES = 180;
const RESET_PATH = "/reinitialiser-mot-de-passe";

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
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_password_resets (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        customer_id INT NOT NULL,
        token_hash CHAR(64) NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_shop_password_resets_token (token_hash),
        INDEX idx_shop_password_resets_customer (customer_id, used_at, expires_at),
        CONSTRAINT fk_shop_password_resets_customer FOREIGN KEY (customer_id)
          REFERENCES shop_customers(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
};

const clean = (value, max) => {
    const text = String(value ?? "").trim().replace(/\s+/g, " ");
    return text ? text.slice(0, max) : "";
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

/** Lifetime of a reset link, clamped so a link is never trivially short or effectively permanent. */
const resetTtlMinutes = (env = process.env) => {
    const raw = Math.trunc(Number(env.SHOP_RESET_TTL_MINUTES));
    if (!Number.isFinite(raw) || raw <= 0) return RESET_TTL_DEFAULT_MINUTES;
    return Math.min(RESET_TTL_MAX_MINUTES, Math.max(RESET_TTL_MIN_MINUTES, raw));
};

/** Only the hash of a reset token is stored, so a database read never yields a usable link. */
const hashResetToken = (token) => createHash("sha256").update(String(token)).digest("hex");

const resetLinkFor = (token, env = process.env) => {
    const origin = String(env.SHOP_STOREFRONT_URL || "http://localhost:5176").replace(/\/+$/, "");
    return `${origin}${RESET_PATH}?token=${encodeURIComponent(token)}`;
};

const RESEND_DEFAULT_BASE = "https://api.resend.com";

/**
 * Which channel reset links go out through, in order of preference:
 *   "email"    RESEND_API_KEY + SHOP_RESET_FROM are set: the API e-mails the link itself
 *   "webhook"  SHOP_RESET_WEBHOOK_URL is set: the link is POSTed to that gateway
 *              (e-mail relay, SMS or WhatsApp gateway, automation)
 *   "console"  nothing is configured: the link only reaches the server log (development)
 */
const resetDeliveryChannel = (env = process.env) => {
    if (String(env.RESEND_API_KEY || "").trim() && String(env.SHOP_RESET_FROM || "").trim()) return "email";
    if (String(env.SHOP_RESET_WEBHOOK_URL || "").trim()) return "webhook";
    return "console";
};

/** Plain-text + HTML body of the reset e-mail (French, the shop's reference language). */
const resetEmail = ({link, expiresMinutes}) => ({
    subject: "SOHOFI BRICO — Réinitialiser votre mot de passe",
    text: [
        "Bonjour,",
        "",
        "Vous avez demandé à réinitialiser le mot de passe de votre compte SOHOFI BRICO.",
        `Ouvrez ce lien pour choisir un nouveau mot de passe : ${link}`,
        `Le lien est valable ${expiresMinutes} minutes et ne fonctionne qu’une seule fois.`,
        "Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.",
        "",
        "SOHOFI BRICO — Matériaux, outillage et fournitures"
    ].join("\n"),
    html: [
        "<div style=\"font-family:Arial,Helvetica,sans-serif;color:#0B2340;line-height:1.5\">",
        "<p>Bonjour,</p>",
        "<p>Vous avez demandé à réinitialiser le mot de passe de votre compte <strong>SOHOFI BRICO</strong>.</p>",
        `<p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#F76B03;color:#0B2340;font-weight:700;text-decoration:none;border-radius:4px">Choisir un nouveau mot de passe</a></p>`,
        `<p style=\"font-size:13px\">Le lien est valable ${expiresMinutes} minutes et ne fonctionne qu’une seule fois.<br>Si le bouton ne fonctionne pas, copiez ce lien : <span style=\"word-break:break-all\">${link}</span></p>`,
        "<p style=\"font-size:13px\">Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.</p>",
        "<p style=\"font-size:13px;color:#5c6774\">SOHOFI BRICO — Matériaux, outillage et fournitures</p>",
        "</div>"
    ].join("")
});

/** Send the reset e-mail through the Resend HTTP API. Returns true when Resend accepted it. */
const sendResetEmail = async ({to, link, expiresMinutes}, env) => {
    const base = String(env.RESEND_API_BASE || RESEND_DEFAULT_BASE).replace(/\/+$/, "");
    const message = resetEmail({link, expiresMinutes});
    try {
        const response = await fetch(`${base}/emails`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`
            },
            body: JSON.stringify({
                from: String(env.SHOP_RESET_FROM).trim(),
                to: [to],
                subject: message.subject,
                text: message.text,
                html: message.html
            })
        });
        if (response.ok) return true;
        console.error(`Reset e-mail provider answered ${response.status}; trying the next channel`);
    } catch (error) {
        console.error("Reset e-mail send failed:", error.message);
    }
    return false;
};

/**
 * Hand a reset link to the configured gateway. Returns the channel that actually took it:
 * "email" (Resend accepted the message), "webhook" (the gateway accepted the payload), or
 * "console" when the link only reached the server log (development, or every gateway failed).
 */
const deliverResetLink = async ({to, link, expiresMinutes}, env = process.env) => {
    if (String(env.RESEND_API_KEY || "").trim() && String(env.SHOP_RESET_FROM || "").trim()) {
        if (await sendResetEmail({to, link, expiresMinutes}, env)) return "email";
    }
    const webhook = String(env.SHOP_RESET_WEBHOOK_URL || "").trim();
    if (webhook) {
        try {
            const response = await fetch(webhook, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    kind: "password_reset",
                    to,
                    link,
                    expires_minutes: expiresMinutes,
                    site: "SOHOFIBRICO"
                })
            });
            if (response.ok) return "webhook";
            console.error(`Reset webhook answered ${response.status}; logging the link instead`);
        } catch (error) {
            console.error("Reset webhook failed:", error.message);
        }
    }
    console.log(`[password reset] ${to}: ${link} (valid ${expiresMinutes} minute(s))`);
    return "console";
};

/**
 * @param {import("express").Express} app
 * @param {() => import("mysql2/promise").Pool} getPool
 * @param {{ secret?: string, env?: NodeJS.ProcessEnv }} [options] overrides for tests
 */
const registerAuthRoutes = (app, getPool, options = {}) => {
    const allowSignup = createRateLimiter(SIGNUP_RATE_LIMIT);
    const allowLogin = createRateLimiter(LOGIN_RATE_LIMIT);
    const allowForgotIp = createRateLimiter(FORGOT_IP_RATE_LIMIT);
    const allowForgotEmail = createRateLimiter(FORGOT_EMAIL_RATE_LIMIT);
    const allowReset = createRateLimiter(RESET_RATE_LIMIT);

    const env = () => options.env ?? process.env;
    const usableSecret = () =>
        options.secret ? (options.secret.length >= SECRET_MIN ? options.secret : null) : authSecret(env());
    const disabled = (res) => res.status(503).json({success: false, error: "Comptes clients indisponibles"});
    const limited = (res) => res.status(429).json({success: false, error: "Trop de tentatives, réessayez plus tard"});
    const invalidLink = (res) =>
        res.status(400).json({success: false, error: "Lien invalide ou expiré", field: "token"});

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
            // Orders this shopper placed as a guest with the same e-mail or phone now belong to the account.
            // A failure here must not lose the account: the sign-up already succeeded.
            let claimedOrders = 0;
            try {
                claimedOrders = await claimGuestOrders(getPool(), created);
            } catch (error) {
                console.error("Shop signup guest-order claim error:", error.message);
            }
            res.status(201).json({
                success: true,
                token: issueToken(created, secret),
                user: publicCustomer(created),
                claimed_orders: claimedOrders
            });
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

    app.post("/api/shop/auth/forgot", async (req, res) => {
        if (!usableSecret()) return disabled(res);
        const email = normaliseEmail(req.body?.email);
        if (!email) return res.status(400).json({success: false, error: "E-mail invalide", field: "email"});
        if (!allowForgotIp(req.ip || "unknown") || !allowForgotEmail(email)) return limited(res);
        const runtime = env();
        const delivery = resetDeliveryChannel(runtime);
        try {
            const [rows] = await getPool().execute("SELECT * FROM shop_customers WHERE email = ? LIMIT 1", [email]);
            const row = rows[0];
            // Unknown addresses get the same answer as known ones: the response never reveals
            // whether an account exists, nor on which channel the link went out.
            if (row) {
                const ttl = resetTtlMinutes(runtime);
                const token = randomBytes(32).toString("base64url");
                const expiresAt = new Date(Date.now() + ttl * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
                const pool = getPool();
                // Only the newest link stays usable: previous outstanding ones are closed.
                await pool.execute(
                    "UPDATE shop_password_resets SET used_at = UTC_TIMESTAMP() WHERE customer_id = ? AND used_at IS NULL",
                    [row.id]
                );
                await pool.execute(
                    "INSERT INTO shop_password_resets (customer_id, token_hash, expires_at) VALUES (?, ?, ?)",
                    [row.id, hashResetToken(token), expiresAt]
                );
                await deliverResetLink({to: row.email, link: resetLinkFor(token, runtime), expiresMinutes: ttl}, runtime);
            }
            res.json({success: true, delivery});
        } catch (error) {
            console.error("Shop password reset request error:", error);
            res.status(500).json({success: false, error: "Demande momentanément indisponible"});
        }
    });

    app.post("/api/shop/auth/reset", async (req, res) => {
        if (!usableSecret()) return disabled(res);
        if (!allowReset(req.ip || "unknown")) return limited(res);
        const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
        if (!token || token.length > RESET_TOKEN_MAX) return invalidLink(res);
        const problem = passwordProblem(req.body?.password);
        if (problem) return res.status(400).json({success: false, error: PASSWORD_MESSAGES[problem], field: "password"});

        let passwordHash;
        try {
            // Hash before touching the database so scrypt never runs inside the transaction.
            passwordHash = await hashPassword(req.body.password);
        } catch (error) {
            console.error("Shop password hash error:", error);
            return res.status(500).json({success: false, error: "Mot de passe non enregistré"});
        }

        const pool = getPool();
        let connection;
        try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            const [resetRows] = await connection.execute(
                `SELECT id, customer_id FROM shop_password_resets
                 WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
                 LIMIT 1 FOR UPDATE`,
                [hashResetToken(token)]
            );
            if (resetRows.length === 0) {
                await connection.rollback();
                return invalidLink(res);
            }
            const customerId = Number(resetRows[0].customer_id);
            const [customerRows] = await connection.execute(
                "SELECT id FROM shop_customers WHERE id = ? LIMIT 1 FOR UPDATE",
                [customerId]
            );
            if (customerRows.length === 0) {
                await connection.rollback();
                return invalidLink(res);
            }
            // Consume every outstanding link for this account, then store the new password and
            // bump token_version so sessions opened with the old password stop working.
            await connection.execute(
                "UPDATE shop_password_resets SET used_at = UTC_TIMESTAMP() WHERE customer_id = ? AND used_at IS NULL",
                [customerId]
            );
            await connection.execute(
                "UPDATE shop_customers SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
                [passwordHash, customerId]
            );
            await connection.commit();
            res.json({success: true});
        } catch (error) {
            if (connection) {
                try { await connection.rollback(); } catch { /* already rolled back */ }
            }
            console.error("Shop password reset error:", error);
            res.status(500).json({success: false, error: "Mot de passe non enregistré"});
        } finally {
            if (connection) connection.release();
        }
    });

    app.get("/api/shop/auth/me", async (req, res) => {
        const secret = usableSecret();
        if (!secret) return disabled(res);
        const token = bearerToken(req);
        if (!token) return res.status(401).json({success: false, error: "Session expirée, reconnectez-vous"});
        try {
            const row = await customerFromToken(getPool(), token, secret);
            if (!row) return res.status(401).json({success: false, error: "Session expirée, reconnectez-vous"});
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
    resetTtlMinutes,
    hashResetToken,
    resetLinkFor,
    resetDeliveryChannel,
    resetEmail,
    deliverResetLink,
    PASSWORD_MESSAGES,
    TOKEN_TTL_SECONDS,
    RESET_PATH,
    SECRET_MIN
};
