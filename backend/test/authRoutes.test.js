const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const express = require("express");
const {
    ensureAuthTables,
    registerAuthRoutes,
    normaliseSignup,
    normaliseLogin,
    publicCustomer,
    SECRET_MIN,
    TOKEN_TTL_SECONDS
} = require("../shop/authRoutes");
const {verifyToken} = require("../shop/authCore");

const SECRET = "0123456789abcdef0123456789abcdef";

/** Minimal in-memory stand-in for the mysql2 pool: only the statements the auth routes send. */
const createFakePool = () => {
    const customers = [];
    const statements = [];
    let nextId = 1;
    const execute = async (sql, params = []) => {
        statements.push({sql, params});
        if (/CREATE TABLE IF NOT EXISTS shop_customers/i.test(sql)) return [{}, []];
        if (/INSERT INTO shop_customers/i.test(sql)) {
            const [name, email, phone, passwordHash] = params;
            if (customers.some((customer) => customer.email === email)) {
                const error = new Error("Duplicate entry");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const row = {id: nextId++, name, email, phone, password_hash: passwordHash, token_version: 1, created_at: new Date()};
            customers.push(row);
            return [{insertId: row.id, affectedRows: 1}, []];
        }
        if (/SELECT \* FROM shop_customers WHERE email = \?/i.test(sql)) {
            return [customers.filter((customer) => customer.email === params[0]).slice(0, 1), []];
        }
        if (/SELECT \* FROM shop_customers WHERE id = \?/i.test(sql)) {
            return [customers.filter((customer) => customer.id === Number(params[0])).slice(0, 1), []];
        }
        if (/UPDATE shop_customers SET token_version = token_version \+ 1 WHERE id = \?/i.test(sql)) {
            const row = customers.find((customer) => customer.id === Number(params[0]));
            if (row) row.token_version += 1;
            return [{affectedRows: row ? 1 : 0}, []];
        }
        throw new Error(`Unexpected SQL: ${sql}`);
    };
    return {pool: {execute}, customers, statements};
};

const withServer = async (pool, options, run) => {
    const app = express();
    app.use(express.json());
    registerAuthRoutes(app, () => pool, options);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        await run(base);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
};

const post = (url, body, token) =>
    fetch(url, {
        method: "POST",
        headers: {"Content-Type": "application/json", ...(token ? {Authorization: `Bearer ${token}`} : {})},
        body: JSON.stringify(body)
    });

const me = (base, token) => fetch(`${base}/api/shop/auth/me`, {headers: token ? {Authorization: `Bearer ${token}`} : {}});

test("signup validation normalises the body and reports the offending field", () => {
    assert.equal(normaliseSignup({name: "A", email: "a@b.co", password: "longenough"}).field, "name");
    assert.equal(normaliseSignup({name: "Sara Test", email: "not-an-email", password: "longenough"}).field, "email");
    assert.equal(normaliseSignup({name: "Sara Test", email: "sara@example.ma", phone: "12345", password: "longenough"}).field, "phone");
    assert.equal(normaliseSignup({name: "Sara Test", email: "sara@example.ma", password: "short"}).field, "password");

    const parsed = normaliseSignup({
        name: "  Sara   Test  ",
        email: "  Sara@Example.MA ",
        phone: "+212 612 345 678",
        password: "correct horse battery"
    });
    assert.equal(parsed.error, undefined);
    assert.deepEqual(parsed.value, {
        name: "Sara Test",
        email: "sara@example.ma",
        phone: "0612345678",
        password: "correct horse battery"
    });
    assert.equal(normaliseSignup({name: "Sara Test", email: "sara@example.ma", password: "longenough"}).value.phone, null);
});

test("login validation keeps wrong passwords as a plain 401 rather than a validation error", () => {
    assert.equal(normaliseLogin({email: "bad", password: "x"}).field, "email");
    assert.equal(normaliseLogin({email: "sara@example.ma", password: ""}).field, "password");
    assert.equal(normaliseLogin({email: "sara@example.ma", password: "x".repeat(129)}).field, "password");
    const parsed = normaliseLogin({email: " Sara@Example.MA ", password: "short"});
    assert.equal(parsed.error, undefined);
    assert.deepEqual(parsed.value, {email: "sara@example.ma", password: "short"});
});

test("publicCustomer never exposes the password hash or token version", () => {
    const row = {id: 4, name: "Sara Test", email: "sara@example.ma", phone: null, password_hash: "scrypt$...", token_version: 3};
    const publicShape = publicCustomer(row);
    assert.deepEqual(Object.keys(publicShape).sort(), ["created_at", "email", "id", "name", "phone"]);
    assert.equal(publicShape.id, 4);
    assert.equal(publicShape.phone, null);
});

test("ensureAuthTables creates the customer table with a unique e-mail key", async () => {
    const {pool, statements} = createFakePool();
    await ensureAuthTables(pool);
    assert.match(statements[0].sql, /CREATE TABLE IF NOT EXISTS shop_customers/);
    assert.match(statements[0].sql, /UNIQUE KEY uq_shop_customers_email \(email\)/);
    assert.match(statements[0].sql, /token_version INT NOT NULL DEFAULT 1/);
});

test("sign-up, sign-in, session check and sign-out work together", async () => {
    const fake = createFakePool();
    await withServer(fake.pool, {secret: SECRET}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, {
            name: "Sara Test",
            email: "Sara@Example.MA",
            phone: "0612345678",
            password: "correct horse battery"
        });
        assert.equal(signup.status, 201);
        const created = await signup.json();
        assert.equal(created.success, true);
        assert.equal(created.user.email, "sara@example.ma");
        assert.equal(created.user.password_hash, undefined);
        assert.equal(fake.customers[0].password_hash.startsWith("scrypt$"), true);
        assert.notEqual(fake.customers[0].password_hash, "correct horse battery");

        const claims = verifyToken(created.token, SECRET, "customer");
        assert.equal(claims.sub, created.user.id);
        assert.equal(claims.ver, 1);
        assert.equal(claims.exp - claims.iat, TOKEN_TTL_SECONDS);

        // A second sign-up with the same e-mail is rejected, whatever the casing.
        const duplicate = await post(`${base}/api/shop/auth/signup`, {
            name: "Other Person",
            email: "SARA@example.ma",
            password: "another long password"
        });
        assert.equal(duplicate.status, 409);
        assert.equal((await duplicate.json()).field, "email");

        // Unknown e-mail and wrong password are indistinguishable.
        const unknown = await post(`${base}/api/shop/auth/login`, {email: "nobody@example.ma", password: "whatever123"});
        const wrong = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "wrong password"});
        assert.equal(unknown.status, 401);
        assert.equal(wrong.status, 401);
        assert.equal((await unknown.json()).error, (await wrong.json()).error);

        const login = await post(`${base}/api/shop/auth/login`, {email: "SARA@example.ma", password: "correct horse battery"});
        assert.equal(login.status, 200);
        const session = await login.json();
        assert.equal(session.user.id, created.user.id);
        assert.equal(session.user.phone, "0612345678");

        const current = await me(base, session.token);
        assert.equal(current.status, 200);
        assert.equal((await current.json()).user.email, "sara@example.ma");

        assert.equal((await me(base)).status, 401);
        assert.equal((await me(base, `${session.token}tampered`)).status, 401);

        // Signing out revokes every token issued before it, including the first session.
        const logout = await post(`${base}/api/shop/auth/logout`, {}, session.token);
        assert.equal(logout.status, 200);
        assert.equal((await me(base, session.token)).status, 401);
        assert.equal((await me(base, created.token)).status, 401);

        // Signing in again works and issues a token with the bumped version.
        const again = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "correct horse battery"});
        assert.equal(again.status, 200);
        const renewed = await again.json();
        assert.equal(verifyToken(renewed.token, SECRET, "customer").ver, 2);
        assert.equal((await me(base, renewed.token)).status, 200);

        // Logout without a usable token is a no-op success (client already signed out).
        assert.equal((await post(`${base}/api/shop/auth/logout`, {})).status, 200);
    });
});

test("tokens signed with another secret or for another role are rejected", async () => {
    const fake = createFakePool();
    await withServer(fake.pool, {secret: SECRET}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, {
            name: "Sara Test",
            email: "sara@example.ma",
            password: "correct horse battery"
        });
        const {token} = await signup.json();
        const {signToken} = require("../shop/authCore");
        const foreign = signToken({typ: "customer", sub: 1, ver: 1}, "f".repeat(SECRET_MIN), 3600);
        const staff = signToken({typ: "staff", sub: 1, ver: 1}, SECRET, 3600);
        assert.equal((await me(base, foreign)).status, 401);
        assert.equal((await me(base, staff)).status, 401);
        assert.equal((await me(base, token)).status, 200);
    });
});

test("login attempts are rate limited per IP and e-mail", async () => {
    const fake = createFakePool();
    await withServer(fake.pool, {secret: SECRET}, async (base) => {
        // Validation failures count too: the limiter runs before any password hashing.
        for (let attempt = 0; attempt < 10; attempt++) {
            const res = await post(`${base}/api/shop/auth/login`, {email: "not-an-email", password: "x"});
            assert.equal(res.status, 400);
        }
        const blocked = await post(`${base}/api/shop/auth/login`, {email: "not-an-email", password: "x"});
        assert.equal(blocked.status, 429);
        // Another address from the same IP keeps its own budget.
        const other = await post(`${base}/api/shop/auth/login`, {email: "also-bad", password: "x"});
        assert.equal(other.status, 400);
    });
});

test("account routes answer 503 until a strong SHOP_AUTH_SECRET is configured", async () => {
    const fake = createFakePool();
    for (const secret of ["", "too-short"]) {
        await withServer(fake.pool, {secret}, async (base) => {
            for (const call of [
                () => post(`${base}/api/shop/auth/signup`, {name: "Sara Test", email: "sara@example.ma", password: "longenough"}),
                () => post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "longenough"}),
                () => me(base, "token"),
                () => post(`${base}/api/shop/auth/logout`, {}, "token")
            ]) {
                const res = await call();
                assert.equal(res.status, 503);
                assert.equal((await res.json()).success, false);
            }
        });
    }
});
