const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const express = require("express");
const mysql = require("mysql2/promise");
const {createHash} = require("node:crypto");
const {ensureShopTables, registerShopRoutes} = require("../shop/shopRoutes");
const {ensureAuthTables, registerAuthRoutes, RESET_PATH} = require("../shop/authRoutes");

// Its own schema, so it can run alongside the checkout suite without either test dropping the
// other's tables (`bash scripts/local-mysql.sh start` provisions sohofi_account_test).
const mysqlUrl = process.env.SHOP_ACCOUNT_TEST_MYSQL_URL;
const allowedDatabase = "sohofi_account_test";
const AUTH_SECRET = "test-secret-0123456789abcdef0123456789";

const quote = (productId, quantity, unitPrice, deliveryFee = 30) => {
    const subtotal = Math.round(quantity * unitPrice * 100) / 100;
    return {
        delivery_method: "delivery",
        items: [{product_id: productId, quantity, unit_price: unitPrice}],
        subtotal,
        delivery_fee: deliveryFee,
        total: Math.round((subtotal + deliveryFee) * 100) / 100
    };
};

const listen = (app) => new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
});

const closeServer = (server) => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
});

const jsonRequest = async (baseUrl, path, {method = "GET", token, body} = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            ...(body ? {"Content-Type": "application/json"} : {}),
            ...(token ? {Authorization: `Bearer ${token}`} : {})
        },
        ...(body ? {body: JSON.stringify(body)} : {})
    });
    return {status: response.status, body: await response.json()};
};

/** Run `run(lines)` while capturing console.log; returns the callback's value. */
const capturingLogs = async (run) => {
    const lines = [];
    const original = console.log;
    console.log = (...parts) => {
        lines.push(parts.map(String).join(" "));
    };
    try {
        return await run(lines);
    } finally {
        console.log = original;
    }
};

test("MySQL account flow: orders attached to the account, my orders list, and password reset", {
    skip: !mysqlUrl && "Set SHOP_ACCOUNT_TEST_MYSQL_URL to the dedicated sohofi_account_test database to run the MySQL account test",
    timeout: 30000
}, async () => {
    const parsedUrl = new URL(mysqlUrl);
    const database = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ""));
    assert.equal(database, allowedDatabase, "Refusing to modify any database except sohofi_account_test");

    process.env.SHOP_AUTH_SECRET = AUTH_SECRET;
    process.env.SHOP_DELIVERY_FEE = "30";
    process.env.SHOP_FREE_DELIVERY_FROM = "500";
    process.env.SHOP_PICKUP_ENABLED = "1";
    process.env.SHOP_MAX_QTY_PER_LINE = "200";
    process.env.SHOP_RESERVATION_MINUTES = "15";
    process.env.SHOP_RESET_TTL_MINUTES = "30";
    process.env.SHOP_STOREFRONT_URL = "http://localhost:5176";
    delete process.env.SHOP_RESET_WEBHOOK_URL;

    const pool = mysql.createPool({
        host: parsedUrl.hostname,
        port: Number(parsedUrl.port || 3306),
        user: decodeURIComponent(parsedUrl.username),
        password: decodeURIComponent(parsedUrl.password),
        database,
        waitForConnections: true,
        connectionLimit: 10,
        decimalNumbers: true,
        timezone: "Z",
        // Loopback test server: allow the caching_sha2_password key exchange (see server.js).
        allowPublicKeyRetrieval: true
    });
    let server;

    try {
        await pool.query("SET FOREIGN_KEY_CHECKS = 0");
        await pool.query(`DROP TABLE IF EXISTS
            shop_password_resets, shop_customers, shop_stock_reservations, shop_order_items, shop_orders,
            sales, products, categories`);
        await pool.query("SET FOREIGN_KEY_CHECKS = 1");
        await pool.query(`CREATE TABLE categories (
            id INT PRIMARY KEY,
            name_fr VARCHAR(120) NOT NULL,
            name_ar VARCHAR(120) NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.query(`CREATE TABLE products (
            id INT PRIMARY KEY,
            name_fr VARCHAR(160) NOT NULL,
            name_ar VARCHAR(160) NULL,
            description_fr TEXT NULL,
            description_ar TEXT NULL,
            category_id INT NULL,
            selling_price DECIMAL(10,2) NOT NULL,
            purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0,
            remaining_stock INT NOT NULL,
            min_stock_level INT NOT NULL DEFAULT 0,
            unit VARCHAR(30) NULL,
            image_url VARCHAR(255) NULL,
            brand VARCHAR(100) NULL,
            sku VARCHAR(80) NULL,
            barcode VARCHAR(80) NULL,
            weight DECIMAL(10,2) NULL,
            dimensions VARCHAR(100) NULL,
            warranty_months INT NULL,
            is_featured TINYINT NOT NULL DEFAULT 0,
            is_active TINYINT NOT NULL DEFAULT 1,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.query(`CREATE TABLE sales (
            id INT AUTO_INCREMENT PRIMARY KEY,
            product_id INT NULL,
            quantity INT NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.execute("INSERT INTO categories (id, name_fr) VALUES (1, 'Test')");
        await pool.execute(`INSERT INTO products (id, name_fr, category_id, selling_price, purchase_price, remaining_stock)
            VALUES (801, 'Account Product', 1, 120, 60, 10),
                   (802, 'Guest Product', 1, 15, 5, 5)`);
        await ensureShopTables(pool);
        await ensureAuthTables(pool);

        const app = express();
        app.use(express.json());
        registerShopRoutes(app, () => pool);
        registerAuthRoutes(app, () => pool);
        app.use((error, _req, res, _next) => res.status(500).json({success: false, error: error.message}));
        server = await listen(app);
        const base = `http://127.0.0.1:${server.address().port}`;

        /* ---- 1. create the account ---- */
        const signup = await jsonRequest(base, "/api/shop/auth/signup", {
            method: "POST",
            body: {name: "Sara Test", email: "sara@example.test", phone: "0612345678", password: "correct horse battery"}
        });
        assert.equal(signup.status, 201);
        const customerId = signup.body.user.id;
        const firstToken = signup.body.token;
        assert.ok(customerId > 0);
        assert.equal(signup.body.user.password_hash, undefined);

        /* ---- 2. the orders endpoint needs a valid session ---- */
        const anonymous = await jsonRequest(base, "/api/shop/orders");
        assert.equal(anonymous.status, 401);
        assert.equal(anonymous.body.code, "AUTH_REQUIRED");

        const forged = await jsonRequest(base, "/api/shop/orders", {token: `${firstToken}tampered`});
        assert.equal(forged.status, 401);
        assert.equal(forged.body.code, "SESSION_EXPIRED");

        const empty = await jsonRequest(base, "/api/shop/orders", {token: firstToken});
        assert.equal(empty.status, 200);
        assert.deepEqual(empty.body, {success: true, orders: []});

        /* ---- 3. an order placed while signed in belongs to the account ---- */
        const accountOrderBody = {
            idempotency_key: "account-order-1",
            // Contact details are intentionally empty: the account profile is the identity.
            customer: {name: "", phone: "", email: ""},
            delivery: {method: "delivery", city: "Casablanca", address: "12 Rue Test"},
            items: [{product_id: 801, quantity: 2}],
            expected_quote: quote(801, 2, 120)
        };
        const accountOrder = await jsonRequest(base, "/api/shop/orders", {
            method: "POST",
            token: firstToken,
            body: accountOrderBody
        });
        assert.equal(accountOrder.status, 201, JSON.stringify(accountOrder.body));
        const firstNumber = accountOrder.body.order.order_number;
        const [accountRow] = await pool.execute("SELECT * FROM shop_orders WHERE order_number = ?", [firstNumber]);
        assert.equal(accountRow[0].customer_id, customerId);
        assert.equal(accountRow[0].customer_name, "Sara Test");
        assert.equal(accountRow[0].customer_phone, "0612345678");
        assert.equal(accountRow[0].customer_email, "sara@example.test");

        /* ---- 4. a guest order is stored without an account ---- */
        const guestOrder = await jsonRequest(base, "/api/shop/orders", {
            method: "POST",
            body: {
                idempotency_key: "guest-order-1",
                customer: {name: "Guest Buyer", phone: "0666666666"},
                delivery: {method: "pickup"},
                items: [{product_id: 802, quantity: 1}],
                expected_quote: {...quote(802, 1, 15, 0), delivery_method: "pickup"}
            }
        });
        assert.equal(guestOrder.status, 201, JSON.stringify(guestOrder.body));
        const [guestRow] = await pool.execute("SELECT * FROM shop_orders WHERE order_number = ?", [
            guestOrder.body.order.order_number
        ]);
        assert.equal(guestRow[0].customer_id, null);

        /* ---- 5. a second account order: newest first, guest order excluded ---- */
        const secondOrder = await jsonRequest(base, "/api/shop/orders", {
            method: "POST",
            token: firstToken,
            body: {
                idempotency_key: "account-order-2",
                delivery: {method: "pickup"},
                items: [{product_id: 801, quantity: 1}],
                expected_quote: {...quote(801, 1, 120, 0), delivery_method: "pickup"}
            }
        });
        assert.equal(secondOrder.status, 201, JSON.stringify(secondOrder.body));
        const secondNumber = secondOrder.body.order.order_number;

        const mine = await jsonRequest(base, "/api/shop/orders", {token: firstToken});
        assert.equal(mine.status, 200);
        assert.equal(mine.body.orders.length, 2, "only the signed-in account's orders are listed");
        assert.deepEqual(
            mine.body.orders.map((order) => order.order_number),
            [secondNumber, firstNumber],
            "newest order first"
        );
        assert.equal(mine.body.orders[0].items.length, 1);
        assert.equal(mine.body.orders[0].items[0].product_id, 801);
        assert.equal(mine.body.orders[1].items[0].quantity, 2);
        assert.equal(mine.body.orders.every((order) => order.customer_phone === undefined), true);

        /* ---- 6. an order sent with a stale token is refused, not silently made as a guest ---- */
        const staleOrder = await jsonRequest(base, "/api/shop/orders", {
            method: "POST",
            token: `${firstToken}tampered`,
            body: {...accountOrderBody, idempotency_key: "stale-token-order"}
        });
        assert.equal(staleOrder.status, 401);
        assert.equal(staleOrder.body.code, "SESSION_EXPIRED");
        const [[countAfterStale]] = await pool.execute("SELECT COUNT(*) AS total FROM shop_orders");
        assert.equal(Number(countAfterStale.total), 3, "no order was written for the rejected request");

        /* ---- 7. password reset link, delivered through the console in development ---- */
        const resetToken = await capturingLogs(async (lines) => {
            const forgot = await jsonRequest(base, "/api/shop/auth/forgot", {
                method: "POST",
                body: {email: "SARA@example.test"}
            });
            assert.equal(forgot.status, 200);
            assert.deepEqual(forgot.body, {success: true, delivery: "console"});
            const line = lines.find((text) => text.includes("[password reset]"));
            assert.ok(line, "the link is written to the server log");
            assert.ok(line.includes(`http://localhost:5176${RESET_PATH}?token=`), line);
            return decodeURIComponent(/token=([A-Za-z0-9_-]+)/.exec(line)[1]);
        });
        assert.ok(resetToken.length >= 32);

        const [storedReset] = await pool.execute("SELECT * FROM shop_password_resets ORDER BY id DESC LIMIT 1");
        assert.equal(storedReset[0].token_hash, createHash("sha256").update(resetToken).digest("hex"));
        assert.notEqual(storedReset[0].token_hash, resetToken);

        const weakPassword = await jsonRequest(base, "/api/shop/auth/reset", {
            method: "POST",
            body: {token: resetToken, password: "short"}
        });
        assert.equal(weakPassword.status, 400);
        assert.equal(weakPassword.body.field, "password");

        const reset = await jsonRequest(base, "/api/shop/auth/reset", {
            method: "POST",
            body: {token: resetToken, password: "brand new password"}
        });
        assert.equal(reset.status, 200);
        assert.deepEqual(reset.body, {success: true});

        const reused = await jsonRequest(base, "/api/shop/auth/reset", {
            method: "POST",
            body: {token: resetToken, password: "another long password"}
        });
        assert.equal(reused.status, 400);

        /* ---- 8. the reset revoked every earlier session and the old password ---- */
        const afterReset = await jsonRequest(base, "/api/shop/orders", {token: firstToken});
        assert.equal(afterReset.status, 401);
        assert.equal(afterReset.body.code, "SESSION_EXPIRED");

        const oldPassword = await jsonRequest(base, "/api/shop/auth/login", {
            method: "POST",
            body: {email: "sara@example.test", password: "correct horse battery"}
        });
        assert.equal(oldPassword.status, 401);

        const newPassword = await jsonRequest(base, "/api/shop/auth/login", {
            method: "POST",
            body: {email: "sara@example.test", password: "brand new password"}
        });
        assert.equal(newPassword.status, 200);
        const secondToken = newPassword.body.token;
        assert.equal(newPassword.body.user.id, customerId);

        const ordersAfterReset = await jsonRequest(base, "/api/shop/orders", {token: secondToken});
        assert.equal(ordersAfterReset.status, 200);
        assert.equal(ordersAfterReset.body.orders.length, 2, "order history survives the password reset");

        const [resetRows] = await pool.execute("SELECT * FROM shop_password_resets");
        assert.equal(resetRows.every((row) => row.used_at !== null), true);

        /* ---- 9. sign-out revokes the token used for the orders list ---- */
        const logout = await jsonRequest(base, "/api/shop/auth/logout", {method: "POST", token: secondToken});
        assert.equal(logout.status, 200);
        const afterLogout = await jsonRequest(base, "/api/shop/orders", {token: secondToken});
        assert.equal(afterLogout.status, 401);
        const meAfterLogout = await jsonRequest(base, "/api/shop/auth/me", {token: secondToken});
        assert.equal(meAfterLogout.status, 401);
    } finally {
        if (server) await closeServer(server);
        await pool.end();
    }
});
