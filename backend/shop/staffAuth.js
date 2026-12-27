// Staff accounts for the back-office queue (/equipe).
//
// Staff passwords are scrypt hashes and their bearer tokens are HMAC-SHA256 strings from
// authCore.js, signed with SHOP_STAFF_SECRET — deliberately a different secret and a different
// token type ("staff") than customer sessions, so neither token can be replayed as the other.
// Staff accounts are created from the command line (`scripts/staff-user.js`), never by sign-up.
const {
    hashPassword,
    verifyPassword,
    burnPasswordCheck,
    passwordProblem,
    signToken,
    verifyToken,
    bearerToken,
    PASSWORD_MIN,
    PASSWORD_MAX
} = require("./authCore");

const STAFF_SECRET_MIN = 32;
const STAFF_TOKEN_TTL_SECONDS = 12 * 60 * 60;
const STAFF_NAME_MAX = 160;
const STAFF_EMAIL_MAX = 190;
const STAFF_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STAFF_ROLES = ["staff", "manager"];

const ensureStaffTables = async (pool) => {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS shop_staff_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        email VARCHAR(190) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('staff','manager') NOT NULL DEFAULT 'staff',
        is_active TINYINT NOT NULL DEFAULT 1,
        token_version INT NOT NULL DEFAULT 1,
        last_login_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_shop_staff_users_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
};

/** Lower-case, trimmed staff e-mail that passed the shape check, otherwise null. */
const normaliseStaffEmail = (value) => {
    const text = String(value ?? "").trim().toLowerCase();
    if (!text || text.length > STAFF_EMAIL_MAX || !STAFF_EMAIL_PATTERN.test(text)) return null;
    return text;
};

/** SHOP_STAFF_SECRET when long enough to sign with, otherwise null (back office disabled). */
const staffSecret = (env = process.env) => {
    const secret = String(env.SHOP_STAFF_SECRET ?? "").trim();
    return secret.length >= STAFF_SECRET_MIN ? secret : null;
};

/** Public shape of a staff row: never includes the password hash or token version. */
const publicStaff = (row) => ({
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    is_active: Boolean(Number(row.is_active)),
    last_login_at: row.last_login_at instanceof Date ? row.last_login_at.toISOString() : row.last_login_at || null
});

/**
 * Validate + normalise a staff sign-in body. Password rules are only presence + a sane upper
 * bound: a wrong password must always produce the same 401, never a validation error.
 */
const normaliseStaffLogin = (body = {}) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {error: "Requête invalide", field: "body"};
    const email = normaliseStaffEmail(body.email);
    if (!email) return {error: "E-mail invalide", field: "email"};
    if (typeof body.password !== "string" || body.password.length === 0) {
        return {error: "Mot de passe requis", field: "password"};
    }
    if (body.password.length > PASSWORD_MAX) return {error: "Mot de passe trop long", field: "password"};
    return {value: {email, password: body.password}};
};

/** Validate a staff creation / password change. Returns { error, field } or { value }. */
const normaliseStaffInput = ({name, email, password, role}) => {
    const cleanName = String(name ?? "").trim().replace(/\s+/g, " ");
    if (cleanName.length < 2) return {error: "Nom requis", field: "name"};
    const cleanEmail = normaliseStaffEmail(email);
    if (!cleanEmail) return {error: "E-mail invalide", field: "email"};
    const problem = passwordProblem(password);
    if (problem) {
        const messages = {
            PASSWORD_REQUIRED: "Mot de passe requis",
            PASSWORD_TOO_SHORT: `Mot de passe trop court (${PASSWORD_MIN} caractères minimum)`,
            PASSWORD_TOO_LONG: `Mot de passe trop long (${PASSWORD_MAX} caractères maximum)`
        };
        return {error: messages[problem] || "Mot de passe invalide", field: "password"};
    }
    const cleanRole = role === undefined ? "staff" : String(role);
    if (!STAFF_ROLES.includes(cleanRole)) return {error: "Rôle inconnu", field: "role"};
    return {value: {name: cleanName.slice(0, STAFF_NAME_MAX), email: cleanEmail, password, role: cleanRole}};
};

const issueStaffToken = (staff, secret) =>
    signToken({typ: "staff", sub: Number(staff.id), ver: Number(staff.token_version) || 1}, secret, STAFF_TOKEN_TTL_SECONDS);

/** The active staff row behind a token, or null when forged, expired, revoked, or disabled. */
const staffFromToken = async (pool, token, secret) => {
    const claims = verifyToken(token, secret, "staff");
    const staffId = Number(claims?.sub);
    if (!claims || !Number.isSafeInteger(staffId) || staffId <= 0) return null;
    const [rows] = await pool.execute("SELECT * FROM shop_staff_users WHERE id = ? LIMIT 1", [staffId]);
    const row = rows[0];
    if (!row || !Number(row.is_active)) return null;
    if (Number(row.token_version) !== Number(claims.ver)) return null;
    return row;
};

/** The staff row for a request's bearer token, or null. Used by the staff route guard. */
const resolveStaff = async (req, pool, env = process.env) => {
    const secret = staffSecret(env);
    const token = bearerToken(req);
    if (!secret || !token) return null;
    return staffFromToken(pool, token, secret);
};

module.exports = {
    STAFF_SECRET_MIN,
    STAFF_TOKEN_TTL_SECONDS,
    STAFF_ROLES,
    ensureStaffTables,
    normaliseStaffEmail,
    normaliseStaffLogin,
    normaliseStaffInput,
    publicStaff,
    staffSecret,
    staffFromToken,
    resolveStaff,
    issueStaffToken,
    hashPassword,
    verifyPassword,
    burnPasswordCheck
};
