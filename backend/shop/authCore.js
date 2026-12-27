// Shared authentication primitives for storefront customer accounts (and, later, staff accounts).
// Only node:crypto: no extra dependencies.
//
//   hashPassword / verifyPassword   scrypt, self-describing "scrypt$N$r$p$salt$hash" strings
//   signToken / verifyToken         compact HMAC-SHA256 bearer tokens: base64url(payload).base64url(sig)
//   bearerToken                     "Authorization: Bearer <token>" -> token | null
//   createRateLimiter               sliding-window in-memory limiter (use a shared store with several replicas)
const {scrypt, randomBytes, timingSafeEqual, createHmac} = require("node:crypto");

const SCRYPT_PARAMS = {N: 16384, r: 8, p: 1};
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

const scryptAsync = (password, salt, keylen, options) =>
    new Promise((resolve, reject) => {
        scrypt(password, salt, keylen, options, (error, key) => (error ? reject(error) : resolve(key)));
    });

/** Unicode-normalise so the same password typed on different keyboards hashes identically. */
const normalisePassword = (password) => String(password ?? "").normalize("NFKC");

const hashPassword = async (password) => {
    const salt = randomBytes(16);
    const {N, r, p} = SCRYPT_PARAMS;
    const key = await scryptAsync(normalisePassword(password), salt, SCRYPT_KEYLEN, {N, r, p, maxmem: SCRYPT_MAXMEM});
    return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join("$");
};

const verifyPassword = async (password, stored) => {
    const parts = String(stored ?? "").split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    // Reject parameters that would let a tampered hash exhaust memory or CPU.
    if (!Number.isSafeInteger(N) || N < 1024 || N > 1048576 || (N & (N - 1)) !== 0) return false;
    if (!Number.isSafeInteger(r) || r < 1 || r > 32 || !Number.isSafeInteger(p) || p < 1 || p > 16) return false;
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length < 8 || expected.length < 16) return false;
    try {
        const key = await scryptAsync(normalisePassword(password), salt, expected.length, {N, r, p, maxmem: SCRYPT_MAXMEM});
        return key.length === expected.length && timingSafeEqual(key, expected);
    } catch {
        return false;
    }
};

let dummyHashPromise = null;
/** Spend the same scrypt time as a real check when no account matches (no user-enumeration by timing). */
const burnPasswordCheck = async (password) => {
    dummyHashPromise ||= hashPassword(randomBytes(12).toString("hex"));
    await verifyPassword(password, await dummyHashPromise);
    return false;
};

/** null when valid, otherwise an error code. */
const passwordProblem = (password) => {
    if (typeof password !== "string" || password.length === 0) return "PASSWORD_REQUIRED";
    const length = [...normalisePassword(password)].length;
    if (length < PASSWORD_MIN) return "PASSWORD_TOO_SHORT";
    if (length > PASSWORD_MAX) return "PASSWORD_TOO_LONG";
    return null;
};

const hmac = (secret, data) => createHmac("sha256", secret).update(data).digest();

/**
 * @param {object} claims  e.g. {typ: "customer", sub: 12, ver: 3}
 * @param {string} secret  at least 32 characters
 * @param {number} ttlSeconds
 */
const signToken = (claims, secret, ttlSeconds, now = Date.now()) => {
    const iat = Math.floor(now / 1000);
    const payload = Buffer.from(JSON.stringify({...claims, iat, exp: iat + Math.max(1, Math.trunc(ttlSeconds))})).toString("base64url");
    return `${payload}.${hmac(secret, payload).toString("base64url")}`;
};

/** Returns the claims when the signature, type, and expiry are valid; otherwise null. */
const verifyToken = (token, secret, expectedType, now = Date.now()) => {
    if (typeof token !== "string" || token.length > 2048) return null;
    const dot = token.indexOf(".");
    if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
    const payload = token.slice(0, dot);
    const signature = Buffer.from(token.slice(dot + 1), "base64url");
    const expected = hmac(secret, payload);
    if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
    let claims;
    try {
        claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
        return null;
    }
    if (!claims || typeof claims !== "object") return null;
    if (expectedType && claims.typ !== expectedType) return null;
    if (!Number.isFinite(claims.exp) || claims.exp <= Math.floor(now / 1000)) return null;
    return claims;
};

const bearerToken = (req) => {
    const header = String(req.headers?.authorization || "");
    const match = /^Bearer\s+([A-Za-z0-9_\-.]+)$/i.exec(header.trim());
    return match ? match[1] : null;
};

/**
 * Sliding-window limiter: `allow(key)` records a hit and returns false once `max` hits
 * happened inside `windowMs`. `allow.reset(key)` forgets a key (e.g. after a successful login).
 */
const createRateLimiter = ({windowMs, max}) => {
    const hits = new Map();
    const allow = (key) => {
        const now = Date.now();
        const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
        recent.push(now);
        hits.set(key, recent);
        if (hits.size > 5000) {
            for (const [k, list] of hits) if (list.every((t) => now - t >= windowMs)) hits.delete(k);
        }
        return recent.length <= max;
    };
    allow.reset = (key) => {
        hits.delete(key);
    };
    return allow;
};

module.exports = {
    PASSWORD_MIN,
    PASSWORD_MAX,
    hashPassword,
    verifyPassword,
    burnPasswordCheck,
    passwordProblem,
    signToken,
    verifyToken,
    bearerToken,
    createRateLimiter
};
