const test = require("node:test");
const assert = require("node:assert/strict");
const {
    ensureStaffTables,
    normaliseStaffEmail,
    normaliseStaffLogin,
    normaliseStaffInput,
    publicStaff,
    staffSecret,
    staffFromToken,
    issueStaffToken
} = require("../shop/staffAuth");
const {verifyToken} = require("../shop/authCore");
const {STAFF_TOKEN_TTL_SECONDS, STAFF_SECRET_MIN} = require("../shop/staffAuth");

const SECRET = "s".repeat(40);

const fakePool = (rows) => ({
    execute: async (sql, params) => {
        if (/^CREATE TABLE IF NOT EXISTS/i.test(sql.trim())) return [{}, []];
        if (/^SELECT \* FROM shop_staff_users WHERE id = \?/i.test(sql.trim())) {
            return [rows.filter((row) => row.id === Number(params[0])), []];
        }
        throw new Error(`Unexpected SQL: ${sql}`);
    }
});

test("staff secrets shorter than the minimum disable the back office", () => {
    assert.equal(staffSecret({}), null);
    assert.equal(staffSecret({SHOP_STAFF_SECRET: "short"}), null);
    assert.equal(staffSecret({SHOP_STAFF_SECRET: "x".repeat(STAFF_SECRET_MIN - 1)}), null);
    assert.equal(staffSecret({SHOP_STAFF_SECRET: SECRET}), SECRET);
});

test("staff e-mails are trimmed and lower-cased, and invalid ones rejected", () => {
    assert.equal(normaliseStaffEmail("  Boss@Shop.MA "), "boss@shop.ma");
    assert.equal(normaliseStaffEmail("not-an-email"), null);
    assert.equal(normaliseStaffEmail(""), null);
    assert.equal(normaliseStaffEmail(`${"a".repeat(200)}@x.ma`), null);
});

test("staff login validation keeps wrong passwords as a plain 401 shape", () => {
    assert.equal(normaliseStaffLogin({email: "bad", password: "x"}).field, "email");
    assert.equal(normaliseStaffLogin({email: "boss@shop.ma", password: ""}).field, "password");
    assert.equal(normaliseStaffLogin({email: "boss@shop.ma", password: "x".repeat(129)}).field, "password");
    assert.deepEqual(normaliseStaffLogin({email: " Boss@Shop.MA ", password: "short"}).value, {
        email: "boss@shop.ma",
        password: "short"
    });
});

test("staff creation input enforces name, e-mail, password rules and role", () => {
    assert.equal(normaliseStaffInput({name: "A", email: "boss@shop.ma", password: "longenough"}).field, "name");
    assert.equal(normaliseStaffInput({name: "Boss", email: "bad", password: "longenough"}).field, "email");
    assert.equal(normaliseStaffInput({name: "Boss", email: "boss@shop.ma", password: "short"}).field, "password");
    assert.equal(normaliseStaffInput({name: "Boss", email: "boss@shop.ma", password: "longenough", role: "admin"}).field, "role");
    const ok = normaliseStaffInput({name: "  Boss   One ", email: " Boss@Shop.MA ", password: "longenough"});
    assert.deepEqual(ok.value, {name: "Boss One", email: "boss@shop.ma", password: "longenough", role: "staff"});
});

test("publicStaff never exposes the password hash or token version", () => {
    const shape = publicStaff({id: 3, name: "Boss", email: "boss@shop.ma", role: "manager", is_active: 1, token_version: 4, password_hash: "scrypt$x"});
    assert.deepEqual(Object.keys(shape).sort(), ["email", "id", "is_active", "last_login_at", "name", "role"]);
    assert.equal(shape.is_active, true);
});

test("ensureStaffTables creates the staff table with a unique e-mail key", async () => {
    let sql = "";
    await ensureStaffTables({
        execute: async (statement) => {
            sql = statement;
            return [{}, []];
        }
    });
    assert.match(sql, /CREATE TABLE IF NOT EXISTS shop_staff_users/);
    assert.match(sql, /UNIQUE KEY uq_shop_staff_users_email \(email\)/);
    assert.match(sql, /token_version INT NOT NULL DEFAULT 1/);
    assert.match(sql, /is_active TINYINT NOT NULL DEFAULT 1/);
});

test("staff tokens are role-scoped, revocable and rejected once the account is disabled", async () => {
    const row = {id: 5, name: "Boss", email: "boss@shop.ma", role: "staff", is_active: 1, token_version: 2};
    const pool = fakePool([row]);
    const token = issueStaffToken(row, SECRET);

    const claims = verifyToken(token, SECRET, "staff");
    assert.equal(claims.sub, 5);
    assert.equal(claims.ver, 2);
    assert.equal(claims.exp - claims.iat, STAFF_TOKEN_TTL_SECONDS);
    // The same token is not a customer token.
    assert.equal(verifyToken(token, SECRET, "customer"), null);
    // Nor is a customer token a staff token.
    const customerToken = require("../shop/authCore").signToken({typ: "customer", sub: 5, ver: 2}, SECRET, 3600);
    assert.equal(await staffFromToken(pool, customerToken, SECRET), null);

    assert.equal((await staffFromToken(pool, token, SECRET)).id, 5);
    assert.equal(await staffFromToken(pool, token, "other".repeat(10)), null);

    // Sign-out / password change bumps token_version: old token stops resolving.
    row.token_version = 3;
    assert.equal(await staffFromToken(pool, token, SECRET), null);
    // Re-issued token with the current version works again.
    assert.equal((await staffFromToken(pool, issueStaffToken(row, SECRET), SECRET)).id, 5);
    // Disabling the account blocks even a current token.
    row.is_active = 0;
    assert.equal(await staffFromToken(pool, issueStaffToken(row, SECRET), SECRET), null);
});
