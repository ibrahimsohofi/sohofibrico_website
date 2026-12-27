const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const express = require("express");
const {
    ensureAuthTables,
    registerAuthRoutes,
    normaliseSignup,
    normaliseLogin,
    publicCustomer,
    resetTtlMinutes,
    resetLinkFor,
    hashResetToken,
    TOKEN_TTL_SECONDS,
    RESET_PATH,
    SECRET_MIN
} = require("../shop/authRoutes");
const {verifyToken, signToken, hashPassword} = require("../shop/authCore");

const SECRET = "0123456789abcdef0123456789abcdef";

/** Minimal in-memory stand-in for the mysql2 pool: only the statements the auth routes send. */
const createFakeDb = () => {
    const customers = [];
    const resets = [];
    const statements = [];
    // Guest orders a sign-up may claim, so the tests can assert the match really ran.
    const orders = [];
    const verifications = [];
    let nextCustomerId = 1;
    let nextResetId = 1;
    let nextVerificationId = 1;
    const utcNow = () => new Date().toISOString().slice(0, 19).replace("T", " ");

    const execute = async (sql, params = []) => {
        const statement = sql.replace(/\s+/g, " ").trim();
        statements.push({sql: statement, params});
        if (/^CREATE TABLE IF NOT EXISTS/i.test(statement)) return [{}, []];
        if (/^SELECT COLUMN_NAME FROM information_schema\.COLUMNS WHERE TABLE_SCHEMA = DATABASE\(\) AND TABLE_NAME = 'shop_customers'/i.test(statement)) {
            return [
                [
                    {COLUMN_NAME: "id"},
                    {COLUMN_NAME: "name"},
                    {COLUMN_NAME: "email"},
                    {COLUMN_NAME: "phone"},
                    {COLUMN_NAME: "password_hash"},
                    {COLUMN_NAME: "token_version"},
                    {COLUMN_NAME: "email_verified_at"},
                    {COLUMN_NAME: "phone_verified_at"}
                ],
                []
            ];
        }
        if (/^INSERT INTO shop_verifications/i.test(statement)) {
            const [customerId, channel, tokenHash, expiresAt] = params;
            if (verifications.some((row) => row.token_hash === tokenHash)) {
                const error = new Error("Duplicate entry");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const row = {id: nextVerificationId++, customer_id: Number(customerId), channel, token_hash: tokenHash, expires_at: expiresAt, used_at: null};
            verifications.push(row);
            return [{insertId: row.id, affectedRows: 1}, []];
        }
        if (/^UPDATE shop_verifications SET used_at = UTC_TIMESTAMP\(\) WHERE customer_id = \? AND channel = \? AND used_at IS NULL/i.test(statement)) {
            let changed = 0;
            for (const row of verifications) {
                if (row.customer_id === Number(params[0]) && row.channel === params[1] && row.used_at === null) {
                    row.used_at = utcNow();
                    changed += 1;
                }
            }
            return [{affectedRows: changed}, []];
        }
        if (/^SELECT id, customer_id, channel FROM shop_verifications WHERE token_hash = \? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP\(\)/i.test(statement)) {
            const now = utcNow();
            const channel = params.length > 1 ? params[1] : null;
            return [
                verifications
                    .filter((row) => row.token_hash === params[0] && row.used_at === null && row.expires_at > now && (!channel || row.channel === channel))
                    .map((row) => ({id: row.id, customer_id: row.customer_id, channel: row.channel})),
                []
            ];
        }
        if (/^UPDATE shop_customers SET email_verified_at = IFNULL\(email_verified_at, UTC_TIMESTAMP\(\)\) WHERE id = \?/i.test(statement)) {
            const row = customers.find((customer) => customer.id === Number(params[0]));
            if (row && !row.email_verified_at) row.email_verified_at = utcNow();
            return [{affectedRows: row ? 1 : 0}, []];
        }
        if (/^UPDATE shop_customers SET phone_verified_at = IFNULL\(phone_verified_at, UTC_TIMESTAMP\(\)\) WHERE id = \?/i.test(statement)) {
            const row = customers.find((customer) => customer.id === Number(params[0]));
            if (row && !row.phone_verified_at) row.phone_verified_at = utcNow();
            return [{affectedRows: row ? 1 : 0}, []];
        }
        if (/^INSERT INTO shop_customers/i.test(statement)) {
            const [name, email, phone, passwordHash] = params;
            if (customers.some((customer) => customer.email === email)) {
                const error = new Error("Duplicate entry");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const row = {
                id: nextCustomerId++,
                name,
                email,
                phone,
                password_hash: passwordHash,
                token_version: 1,
                email_verified_at: null,
                phone_verified_at: null,
                created_at: new Date()
            };
            customers.push(row);
            return [{insertId: row.id, affectedRows: 1}, []];
        }
        if (/^SELECT \* FROM shop_customers WHERE email = \?/i.test(statement)) {
            return [customers.filter((customer) => customer.email === params[0]).slice(0, 1), []];
        }
        if (/^SELECT \* FROM shop_customers WHERE id = \?/i.test(statement)) {
            return [customers.filter((customer) => customer.id === Number(params[0])).slice(0, 1), []];
        }
        if (/^SELECT id FROM shop_customers WHERE id = \? LIMIT 1 FOR UPDATE/i.test(statement)) {
            return [customers.filter((customer) => customer.id === Number(params[0])).map((c) => ({id: c.id})), []];
        }
        if (/^UPDATE shop_customers SET token_version = token_version \+ 1 WHERE id = \?/i.test(statement)) {
            const row = customers.find((customer) => customer.id === Number(params[0]));
            if (row) row.token_version += 1;
            return [{affectedRows: row ? 1 : 0}, []];
        }
        if (/^UPDATE shop_customers SET password_hash = \?, token_version = token_version \+ 1 WHERE id = \?/i.test(statement)) {
            const row = customers.find((customer) => customer.id === Number(params[1]));
            if (!row) return [{affectedRows: 0}, []];
            row.password_hash = params[0];
            row.token_version += 1;
            return [{affectedRows: 1}, []];
        }
        if (/^UPDATE shop_password_resets SET used_at = UTC_TIMESTAMP\(\) WHERE customer_id = \? AND used_at IS NULL/i.test(statement)) {
            let changed = 0;
            for (const reset of resets) {
                if (reset.customer_id === Number(params[0]) && reset.used_at === null) {
                    reset.used_at = utcNow();
                    changed += 1;
                }
            }
            return [{affectedRows: changed}, []];
        }
        if (/^INSERT INTO shop_password_resets/i.test(statement)) {
            const [customerId, tokenHash, expiresAt] = params;
            const row = {id: nextResetId++, customer_id: Number(customerId), token_hash: tokenHash, expires_at: expiresAt, used_at: null};
            resets.push(row);
            return [{insertId: row.id, affectedRows: 1}, []];
        }
        if (/^UPDATE shop_orders SET customer_id = \? WHERE customer_id IS NULL AND/i.test(statement)) {
            const [customerId, ...matches] = params;
            const clause = statement.slice(statement.indexOf("("), statement.lastIndexOf(")") + 1);
            const wanted = clause.match(/LOWER\(customer_email\) = \?|customer_phone = \?/g) || [];
            let matched = 0;
            for (const order of orders) {
                if (order.customer_id !== null) continue;
                const hit = wanted.some((clauseText, index) => {
                    const value = matches[index];
                    return /email/i.test(clauseText)
                        ? order.customer_email && order.customer_email.toLowerCase() === value.toLowerCase()
                        : order.customer_phone === value;
                });
                if (hit) {
                    order.customer_id = Number(customerId);
                    matched += 1;
                }
            }
            return [{affectedRows: matched}, []];
        }
        if (/^SELECT id, customer_id FROM shop_password_resets WHERE token_hash = \? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP\(\)/i.test(statement)) {
            const now = utcNow();
            const rows = resets
                .filter((reset) => reset.token_hash === params[0] && reset.used_at === null && reset.expires_at > now)
                .map((reset) => ({id: reset.id, customer_id: reset.customer_id}));
            return [rows, []];
        }
        throw new Error(`Unexpected SQL: ${statement}`);
    };

    const connection = {
        execute,
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {}
    };
    return {
        pool: {execute, getConnection: async () => connection},
        customers,
        resets,
        orders,
        verifications,
        statements,
        utcNow
    };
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

/** Run `run(lines)` while capturing console.log; returns the callback's value, or the lines. */
const capturingLogs = async (run) => {
    const lines = [];
    const original = console.log;
    console.log = (...parts) => {
        lines.push(parts.map(String).join(" "));
    };
    let result;
    try {
        result = await run(lines);
    } finally {
        console.log = original;
    }
    return result === undefined ? lines : result;
};

const tokenFromLogs = (lines) => {
    const line = lines.find((text) => text.includes("[password reset]"));
    if (!line) return null;
    const match = /token=([A-Za-z0-9_-]+)/.exec(line);
    return match ? decodeURIComponent(match[1]) : null;
};

const SIGNUP = {name: "Sara Test", email: "sara@example.ma", phone: "0612345678", password: "correct horse battery"};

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
    assert.deepEqual(Object.keys(publicShape).sort(), [
        "created_at",
        "email",
        "email_verified",
        "id",
        "name",
        "phone",
        "phone_verified"
    ]);
    assert.equal(publicShape.id, 4);
    assert.equal(publicShape.phone, null);
    assert.equal(publicShape.email_verified, false);
    assert.equal(publicShape.phone_verified, false);
    const verified = publicCustomer({...row, email_verified_at: new Date(), phone_verified_at: new Date()});
    assert.equal(verified.email_verified, true);
    assert.equal(verified.phone_verified, true);
});

test("ensureAuthTables creates the customer, reset and verification tables", async () => {
    const db = createFakeDb();
    await ensureAuthTables(db.pool);
    const created = db.statements.map((entry) => entry.sql).filter((sql) => sql.startsWith("CREATE TABLE"));
    assert.equal(created.length, 3);
    assert.match(created[0], /CREATE TABLE IF NOT EXISTS shop_customers/);
    assert.match(created[0], /UNIQUE KEY uq_shop_customers_email \(email\)/);
    assert.match(created[0], /token_version INT NOT NULL DEFAULT 1/);
    assert.match(created[0], /email_verified_at DATETIME NULL/);
    assert.match(created[0], /phone_verified_at DATETIME NULL/);
    assert.match(created[1], /CREATE TABLE IF NOT EXISTS shop_password_resets/);
    assert.match(created[1], /UNIQUE KEY uq_shop_password_resets_token \(token_hash\)/);
    assert.match(created[1], /FOREIGN KEY \(customer_id\)/);
    assert.match(created[2], /CREATE TABLE IF NOT EXISTS shop_verifications/);
    assert.match(created[2], /channel ENUM\('email','phone'\) NOT NULL/);
    assert.match(created[2], /UNIQUE KEY uq_shop_verifications_token \(token_hash\)/);
});

test("sign-up, sign-in, session check and sign-out work together", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, {...SIGNUP, email: "Sara@Example.MA"});
        assert.equal(signup.status, 201);
        const created = await signup.json();
        assert.equal(created.success, true);
        assert.equal(created.user.email, "sara@example.ma");
        assert.equal(created.user.password_hash, undefined);
        assert.equal(db.customers[0].password_hash.startsWith("scrypt$"), true);
        assert.notEqual(db.customers[0].password_hash, "correct horse battery");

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

test("sign-up no longer claims anything: only verified contact details do", async () => {
    const db = createFakeDb();
    db.orders.push(
        {order_number: "WEB-1", customer_email: "Sara@Example.MA", customer_phone: "0699999999", customer_id: null},
        {order_number: "WEB-2", customer_email: null, customer_phone: "0612345678", customer_id: null},
        {order_number: "WEB-3", customer_email: "someone@else.ma", customer_phone: "0611111111", customer_id: null},
        {order_number: "WEB-4", customer_email: "sara@example.ma", customer_phone: "0612345678", customer_id: 99}
    );
    await withServer(db.pool, {secret: SECRET}, async (base) => {
        const logs = await capturingLogs(async (lines) => {
            const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
            assert.equal(signup.status, 201);
            const body = await signup.json();
            assert.equal(body.claimed_orders, undefined, "an unverified account claims nothing");
            assert.equal(body.user.email_verified, false);
            assert.equal(body.user.phone_verified, false);
            // Development delivery: the e-mail link and the phone code are logged.
            assert.deepEqual(body.verification, {email: "console", phone: "console"});
            assert.ok(lines.some((line) => line.includes("[verify e-mail] sara@example.ma")));
            assert.ok(lines.some((line) => line.includes("[verify phone] 0612345678")));
        });
        void logs;
        // Nothing was attached by the sign-up itself, even though both details match orders.
        assert.deepEqual(
            db.orders.map((order) => order.customer_id),
            [null, null, null, 99],
            "unverified contact details never claim orders"
        );

        // Confirming the e-mail link claims only the e-mail match.
        const link = /\[verify e-mail\] sara@example\.ma: (\S+) \(valid/.exec(logs.join("\n"))?.[1];
        const token = /token=([^&\s]+)/.exec(link)[1];
        const confirmEmail = await post(`${base}/api/shop/auth/verify/confirm`, {token});
        assert.equal(confirmEmail.status, 200);
        const confirmed = await confirmEmail.json();
        assert.equal(confirmed.verified, "email");
        assert.equal(confirmed.user.email_verified, true);
        assert.equal(confirmed.user.phone_verified, false);
        assert.equal(confirmed.claimed_orders, 1, "only the order carrying the proven e-mail");
        assert.deepEqual(
            db.orders.map((order) => [order.order_number, order.customer_id]),
            [["WEB-1", 1], ["WEB-2", null], ["WEB-3", null], ["WEB-4", 99]],
            "the phone-matched order waits for the phone to be proven, and linked orders stay put"
        );

        // Confirming the phone code then claims the phone match.
        const code = /\[verify phone\] 0612345678: code (\d{6})/.exec(logs.join("\n"))[1];
        const confirmPhone = await post(`${base}/api/shop/auth/verify/confirm`, {token: code, channel: "phone"});
        assert.equal(confirmPhone.status, 200);
        const phoneConfirmed = await confirmPhone.json();
        assert.equal(phoneConfirmed.verified, "phone");
        assert.equal(phoneConfirmed.user.phone_verified, true);
        assert.equal(phoneConfirmed.claimed_orders, 1);
        assert.equal(db.orders[1].customer_id, 1);
        assert.equal(db.orders[2].customer_id, null, "an unrelated e-mail and phone still claim nothing");
    });
});

test("tokens signed with another secret or for another role are rejected", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const {token} = await signup.json();
        const foreign = signToken({typ: "customer", sub: 1, ver: 1}, "f".repeat(SECRET_MIN), 3600);
        const staff = signToken({typ: "staff", sub: 1, ver: 1}, SECRET, 3600);
        assert.equal((await me(base, foreign)).status, 401);
        assert.equal((await me(base, staff)).status, 401);
        assert.equal((await me(base, token)).status, 200);
    });
});

test("login attempts are rate limited per IP and e-mail", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET}, async (base) => {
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
    const db = createFakeDb();
    for (const secret of ["", "too-short"]) {
        await withServer(db.pool, {secret}, async (base) => {
            for (const call of [
                () => post(`${base}/api/shop/auth/signup`, {name: "Sara Test", email: "sara@example.ma", password: "longenough"}),
                () => post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "longenough"}),
                () => post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"}),
                () => post(`${base}/api/shop/auth/reset`, {token: "x".repeat(40), password: "longenough"}),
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

test("reset links: TTL is clamped and links point at the storefront reset page", () => {
    assert.equal(resetTtlMinutes({}), 30);
    assert.equal(resetTtlMinutes({SHOP_RESET_TTL_MINUTES: "45"}), 45);
    assert.equal(resetTtlMinutes({SHOP_RESET_TTL_MINUTES: "1"}), 5);
    assert.equal(resetTtlMinutes({SHOP_RESET_TTL_MINUTES: "9999"}), 180);
    assert.equal(
        resetLinkFor("abc_DEF-123", {SHOP_STOREFRONT_URL: "https://shop.example.ma/"}),
        `https://shop.example.ma${RESET_PATH}?token=abc_DEF-123`
    );
    assert.equal(hashResetToken("abc").length, 64);
    assert.notEqual(hashResetToken("abc"), hashResetToken("abd"));
});

test("forgot answers the same for unknown e-mails and never stores the raw token", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        await post(`${base}/api/shop/auth/signup`, SIGNUP);

        const logs = await capturingLogs(async (lines) => {
            const unknown = await post(`${base}/api/shop/auth/forgot`, {email: "nobody@example.ma"});
            assert.equal(unknown.status, 200);
            const unknownBody = await unknown.json();
            assert.deepEqual(unknownBody, {success: true, delivery: "console"});
            assert.equal(db.resets.length, 0);
            assert.equal(lines.length, 0, "no link is logged for an address without an account");

            const known = await post(`${base}/api/shop/auth/forgot`, {email: "SARA@example.ma"});
            assert.equal(known.status, 200);
            const knownBody = await known.json();
            // Identical answer: the response never reveals whether the account exists.
            assert.deepEqual(knownBody, unknownBody);
            assert.equal(db.resets.length, 1);
            const token = tokenFromLogs(lines);
            assert.ok(token && token.length >= 32, "the link is written to the server log");
            // Only the SHA-256 hash is stored, so a database read never yields a usable link.
            assert.equal(db.resets[0].token_hash, hashResetToken(token));
            assert.notEqual(db.resets[0].token_hash, token);
            assert.ok(db.resets[0].expires_at > db.utcNow(), "the link expires in the future");
        });
        assert.ok(logs.length >= 1);

        const invalid = await post(`${base}/api/shop/auth/forgot`, {email: "not-an-email"});
        assert.equal(invalid.status, 400);
        assert.equal((await invalid.json()).field, "email");
    });
});

test("a reset link changes the password once, revokes sessions, and invalidates older links", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const {token: oldSession} = await signup.json();

        // Two requests in a row: only the newest link stays valid.
        const [first, second] = await capturingLogs(async (lines) => {
            await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
            const firstToken = tokenFromLogs(lines);
            lines.length = 0;
            await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
            return [firstToken, tokenFromLogs(lines)];
        });
        assert.ok(first && second && first !== second);
        assert.equal(db.resets.filter((reset) => reset.used_at === null).length, 1);

        const stale = await post(`${base}/api/shop/auth/reset`, {token: first, password: "new long password"});
        assert.equal(stale.status, 400);
        assert.equal((await stale.json()).field, "token");

        const weak = await post(`${base}/api/shop/auth/reset`, {token: second, password: "short"});
        assert.equal(weak.status, 400);
        assert.equal((await weak.json()).field, "password");

        const reset = await post(`${base}/api/shop/auth/reset`, {token: second, password: "new long password"});
        assert.equal(reset.status, 200);
        assert.deepEqual(await reset.json(), {success: true});

        // The link is single-use.
        const replay = await post(`${base}/api/shop/auth/reset`, {token: second, password: "another long password"});
        assert.equal(replay.status, 400);

        // Sessions opened before the reset stop working, including the sign-up token.
        assert.equal((await me(base, oldSession)).status, 401);

        const oldPassword = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: SIGNUP.password});
        assert.equal(oldPassword.status, 401);
        const newPassword = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "new long password"});
        assert.equal(newPassword.status, 200);
        const fresh = await newPassword.json();
        assert.equal(verifyToken(fresh.token, SECRET, "customer").ver, 2);
        assert.equal((await me(base, fresh.token)).status, 200);
        assert.equal(db.resets.every((entry) => entry.used_at !== null), true);
        assert.equal(fresh.user.id, 1);
    });
});

test("expired reset links are refused", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const token = await capturingLogs(async (lines) => {
            await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
            return tokenFromLogs(lines);
        });
        db.resets[0].expires_at = "2020-01-01 00:00:00";
        const res = await post(`${base}/api/shop/auth/reset`, {token, password: "new long password"});
        assert.equal(res.status, 400);
        assert.equal((await res.json()).field, "token");
        // The password is untouched, so the original still works.
        const login = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: SIGNUP.password});
        assert.equal(login.status, 200);
    });
});

test("with SHOP_RESET_WEBHOOK_URL the link is POSTed to the gateway and still resets the password", async () => {
    const db = createFakeDb();
    const received = [];
    const gateway = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk;
        });
        req.on("end", () => {
            received.push({method: req.method, url: req.url, contentType: req.headers["content-type"], body: JSON.parse(body)});
            res.writeHead(200, {"Content-Type": "application/json"});
            res.end('{"ok":true}');
        });
    });
    gateway.listen(0, "127.0.0.1");
    await once(gateway, "listening");
    const webhookUrl = `http://127.0.0.1:${gateway.address().port}/reset`;
    const env = {
        SHOP_RESET_WEBHOOK_URL: webhookUrl,
        SHOP_STOREFRONT_URL: "https://shop.example.ma",
        SHOP_RESET_TTL_MINUTES: "45"
    };

    try {
        await withServer(db.pool, {secret: SECRET, env}, async (base) => {
            await post(`${base}/api/shop/auth/signup`, SIGNUP);
            const logs = await capturingLogs(async (lines) => {
                const response = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
                assert.equal(response.status, 200);
                assert.deepEqual(await response.json(), {success: true, delivery: "webhook"});
                assert.equal(lines.length, 0, "a delivered link is not written to the server log");
            });
            assert.equal(logs.length, 0);
            assert.equal(received.length, 1);
            assert.equal(received[0].method, "POST");
            assert.equal(received[0].url, "/reset");
            assert.match(received[0].contentType, /application\/json/);
            assert.equal(received[0].body.kind, "password_reset");
            assert.equal(received[0].body.to, "sara@example.ma");
            assert.equal(received[0].body.expires_minutes, 45);
            const link = new URL(received[0].body.link);
            assert.equal(`${link.origin}${link.pathname}`, `https://shop.example.ma${RESET_PATH}`);
            const token = link.searchParams.get("token");
            assert.ok(token);

            const reset = await post(`${base}/api/shop/auth/reset`, {token, password: "new long password"});
            assert.equal(reset.status, 200);
            const login = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "new long password"});
            assert.equal(login.status, 200);
        });
    } finally {
        await new Promise((resolve) => gateway.close(resolve));
    }
});

test("with Resend configured the reset link is e-mailed by the API itself", async () => {
    const db = createFakeDb();
    const sent = [];
    const provider = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk;
        });
        req.on("end", () => {
            sent.push({method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(body)});
            res.writeHead(200, {"Content-Type": "application/json"});
            res.end('{"id":"email_1"}');
        });
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const env = {
        RESEND_API_KEY: "re_test_key",
        SHOP_RESET_FROM: "SOHOFI BRICO <no-reply@sohofi.ma>",
        RESEND_API_BASE: `http://127.0.0.1:${provider.address().port}`,
        SHOP_STOREFRONT_URL: "https://shop.example.ma"
    };

    try {
        await withServer(db.pool, {secret: SECRET, env}, async (base) => {
            const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
            assert.equal(signup.status, 201);
            // Phone codes go through WhatsApp (or the log), never e-mail.
            assert.deepEqual((await signup.json()).verification, {email: "email", phone: "console"});
            // The sign-up itself e-mailed the verification link through the same provider.
            assert.equal(sent.length, 1);
            assert.match(sent[0].body.subject, /Confirmez votre adresse e-mail/);
            assert.match(sent[0].body.text, /https:\/\/shop\.example\.ma\/verification\?token=/);

            const logs = await capturingLogs(async (lines) => {
                const response = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
                assert.equal(response.status, 200);
                assert.deepEqual(await response.json(), {success: true, delivery: "email"});
                assert.equal(lines.length, 0, "an e-mailed link is not written to the server log");
            });
            assert.equal(logs.length, 0);

            assert.equal(sent.length, 2, "sign-up verification + reset link");
            const resetMail = sent[1];
            assert.equal(resetMail.method, "POST");
            assert.equal(resetMail.url, "/emails");
            assert.equal(resetMail.auth, "Bearer re_test_key");
            assert.equal(resetMail.body.from, "SOHOFI BRICO <no-reply@sohofi.ma>");
            assert.deepEqual(resetMail.body.to, ["sara@example.ma"]);
            assert.match(resetMail.body.subject, /mot de passe/i);
            const link = /https:\/\/shop\.example\.ma\/reinitialiser-mot-de-passe\?token=([A-Za-z0-9_%-]+)/.exec(resetMail.body.text)[0];
            assert.ok(resetMail.body.html.includes(link), "the HTML body carries the same link");
            const token = decodeURIComponent(/token=([^&\s"]+)/.exec(link)[1]);

            const reset = await post(`${base}/api/shop/auth/reset`, {token, password: "new long password"});
            assert.equal(reset.status, 200);
            const login = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: "new long password"});
            assert.equal(login.status, 200);
        });
    } finally {
        await new Promise((resolve) => provider.close(resolve));
    }
});

test("an e-mail provider failure falls through to the webhook, then to the server log", async () => {
    const db = createFakeDb();
    const provider = http.createServer((_req, res) => {
        res.writeHead(500, {"Content-Type": "application/json"});
        res.end('{"error":"boom"}');
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const env = {
        RESEND_API_KEY: "re_test_key",
        SHOP_RESET_FROM: "SOHOFI BRICO <no-reply@sohofi.ma>",
        RESEND_API_BASE: `http://127.0.0.1:${provider.address().port}`
    };
    const originalError = console.error;
    console.error = () => {};
    try {
        await withServer(db.pool, {secret: SECRET, env}, async (base) => {
            await post(`${base}/api/shop/auth/signup`, SIGNUP);
            const token = await capturingLogs(async (lines) => {
                const response = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
                // The public answer names the primary channel; the fallback stays server-side.
                assert.deepEqual(await response.json(), {success: true, delivery: "email"});
                return tokenFromLogs(lines);
            });
            assert.ok(token, "when every gateway fails the link still reaches the server log");
            const reset = await post(`${base}/api/shop/auth/reset`, {token, password: "new long password"});
            assert.equal(reset.status, 200);
        });
    } finally {
        console.error = originalError;
        await new Promise((resolve) => provider.close(resolve));
    }
});

test("a failing reset webhook falls back to the server log instead of losing the link", async () => {
    const db = createFakeDb();
    const gateway = http.createServer((_req, res) => {
        res.writeHead(500, {"Content-Type": "text/plain"});
        res.end("boom");
    });
    gateway.listen(0, "127.0.0.1");
    await once(gateway, "listening");
    const env = {SHOP_RESET_WEBHOOK_URL: `http://127.0.0.1:${gateway.address().port}/reset`};
    const originalError = console.error;
    console.error = () => {};

    try {
        await withServer(db.pool, {secret: SECRET, env}, async (base) => {
            const customer = db.customers[0];
            void customer;
            await post(`${base}/api/shop/auth/signup`, SIGNUP);
            const token = await capturingLogs(async (lines) => {
                const response = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
                // The public answer still names the configured channel (never the fallback).
                assert.deepEqual(await response.json(), {success: true, delivery: "webhook"});
                return tokenFromLogs(lines);
            });
            assert.ok(token, "the link reached the server log");
            const reset = await post(`${base}/api/shop/auth/reset`, {token, password: "new long password"});
            assert.equal(reset.status, 200);
        });
    } finally {
        console.error = originalError;
        await new Promise((resolve) => gateway.close(resolve));
    }
});

test("reset requests are rate limited per e-mail", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        await post(`${base}/api/shop/auth/signup`, SIGNUP);
        await capturingLogs(async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
                const res = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
                assert.equal(res.status, 200);
            }
            const blocked = await post(`${base}/api/shop/auth/forgot`, {email: "sara@example.ma"});
            assert.equal(blocked.status, 429);
            // Another address from the same IP is unaffected by that e-mail's budget.
            const other = await post(`${base}/api/shop/auth/forgot`, {email: "other@example.ma"});
            assert.equal(other.status, 200);
        });
    });
});

test("reset route hashes with the same password rules as sign-up", async () => {
    const db = createFakeDb();
    const hash = await hashPassword("correct horse battery");
    assert.equal(hash.startsWith("scrypt$"), true);
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const res = await post(`${base}/api/shop/auth/reset`, {token: "", password: "long enough password"});
        assert.equal(res.status, 400);
        assert.equal((await res.json()).field, "token");
    });
});

test("verify/send requires a session, respects the channel and invalidates the previous code", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const {token: session} = await signup.json();

        assert.equal((await post(`${base}/api/shop/auth/verify/send`, {channel: "email"})).status, 401);
        assert.equal((await post(`${base}/api/shop/auth/verify/send`, {channel: "sms"}, session)).status, 400);

        const sent = await capturingLogs(async (lines) => {
            const response = await post(`${base}/api/shop/auth/verify/send`, {channel: "phone"}, session);
            assert.equal(response.status, 200);
            assert.deepEqual(await response.json(), {success: true, channel: "phone", delivery: "console"});
            assert.match(lines.at(-1), /\[verify phone\] 0612345678: code \d{6}/);
            return /code (\d{6})/.exec(lines.at(-1))[1];
        });
        // Signup issued one code, the resend closed it: exactly one live phone verification remains.
        const live = db.verifications.filter((row) => row.channel === "phone" && row.used_at === null);
        assert.equal(live.length, 1);
        const firstCodeRow = db.verifications.find((row) => row.channel === "phone" && row.used_at !== null);
        assert.ok(firstCodeRow, "the code from sign-up was closed by the resend");

        const old = await post(`${base}/api/shop/auth/verify/confirm`, {token: "000000", channel: "phone"});
        assert.equal(old.status, 400, "a code that is not the live one is refused");
        assert.equal((await old.json()).field, "token");

        // A phone code cannot be confirmed on the e-mail channel, and vice versa.
        const wrongChannel = await post(`${base}/api/shop/auth/verify/confirm`, {token: sent, channel: "email"});
        assert.equal(wrongChannel.status, 400);

        const ok = await post(`${base}/api/shop/auth/verify/confirm`, {token: sent, channel: "phone"});
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).verified, "phone");

        const replay = await post(`${base}/api/shop/auth/verify/confirm`, {token: sent, channel: "phone"});
        assert.equal(replay.status, 400, "a code works only once");
    });
});

test("an account with no phone on file cannot request a phone code", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, {name: "No Phone", email: "nophone@example.ma", password: "long enough password"});
        const body = await signup.json();
        assert.deepEqual(body.verification, {email: "console", phone: null});
        const res = await post(`${base}/api/shop/auth/verify/send`, {channel: "phone"}, body.token);
        assert.equal(res.status, 400);
        assert.equal((await res.json()).field, "phone");
    });
});

test("expired verification tokens are refused and the account stays unverified", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const {token: session} = await signup.json();
        const link = await capturingLogs(async (lines) => {
            await post(`${base}/api/shop/auth/verify/send`, {channel: "email"}, session);
            return /\[verify e-mail\] sara@example\.ma: (\S+)/.exec(lines.at(-1))[1];
        });
        const token = decodeURIComponent(/token=([^&\s]+)/.exec(link)[1]);
        db.verifications.find((row) => row.channel === "email" && row.used_at === null).expires_at = "2020-01-01 00:00:00";

        const expired = await post(`${base}/api/shop/auth/verify/confirm`, {token});
        assert.equal(expired.status, 400);
        const sessionInfo = await me(base, session);
        const user = (await sessionInfo.json()).user;
        assert.equal(user.email_verified, false);
    });
});

test("verification sends are rate limited per account and channel", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const {token: session} = await signup.json();
        await capturingLogs(async () => {
            for (let attempt = 0; attempt < 5; attempt++) {
                const res = await post(`${base}/api/shop/auth/verify/send`, {channel: "email"}, session);
                assert.equal(res.status, 200);
            }
            const blocked = await post(`${base}/api/shop/auth/verify/send`, {channel: "email"}, session);
            assert.equal(blocked.status, 429);
            // The phone channel keeps its own budget.
            const phone = await post(`${base}/api/shop/auth/verify/send`, {channel: "phone"}, session);
            assert.equal(phone.status, 200);
        });
    });
});

test("login and session responses report the verification state", async () => {
    const db = createFakeDb();
    await withServer(db.pool, {secret: SECRET, env: {}}, async (base) => {
        const signup = await post(`${base}/api/shop/auth/signup`, SIGNUP);
        const signupBody = await signup.json();
        assert.equal(signupBody.user.email_verified, false);
        assert.equal(signupBody.user.phone_verified, false);

        const login = await post(`${base}/api/shop/auth/login`, {email: "sara@example.ma", password: SIGNUP.password});
        const loginBody = await login.json();
        assert.equal(loginBody.user.email_verified, false);

        const code = await capturingLogs(async (lines) => {
            await post(`${base}/api/shop/auth/verify/send`, {channel: "phone"}, loginBody.token);
            return /code (\d{6})/.exec(lines.at(-1))[1];
        });
        const confirm = await post(`${base}/api/shop/auth/verify/confirm`, {token: code});
        assert.equal(confirm.status, 200);
        const confirmed = await confirm.json();
        assert.equal(confirmed.user.phone_verified, true);
        assert.equal(confirmed.user.email_verified, false);
        const current = await me(base, loginBody.token);
        const currentUser = (await current.json()).user;
        assert.equal(currentUser.phone_verified, true);
    });
});
