const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const express = require("express");
const mysql = require("mysql2/promise");
const {createHash} = require("node:crypto");
const {ensureShopTables, registerShopRoutes} = require("../shop/shopRoutes");
const {ensureAuthTables, registerAuthRoutes, RESET_PATH} = require("../shop/authRoutes");
const {registerStaffRoutes, ensureStaffTables} = require("../shop/staffRoutes");
const {hashPassword} = require("../shop/authCore");

// Its own schema, so it can run alongside the checkout suite without either test dropping the
// other's tables (`bash scripts/local-mysql.sh start` provisions sohofi_account_test).
const mysqlUrl = process.env.SHOP_ACCOUNT_TEST_MYSQL_URL;
const allowedDatabase = "sohofi_account_test";
const AUTH_SECRET = "test-secret-0123456789abcdef0123456789";
const STAFF_SECRET = "test-staff-secret-0123456789abcdef0123456";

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
            shop_order_events, shop_password_resets, shop_customers, shop_staff_users,
            shop_stock_reservations, shop_order_items, shop_orders, sales, products, categories`);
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
        await ensureStaffTables(pool);
        process.env.SHOP_STAFF_SECRET = STAFF_SECRET;
        await pool.execute(
            "INSERT INTO shop_staff_users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
            ["Boss One", "boss@sohofi.test", await hashPassword("staff long password"), "manager"]
        );

        const app = express();
        app.use(express.json());
        registerShopRoutes(app, () => pool);
        registerAuthRoutes(app, () => pool);
        registerStaffRoutes(app, () => pool);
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

        /* ---- 10. staff back office: queue, confirm, ship, deliver, cancel, note ---- */
        const staffBare = await jsonRequest(base, "/api/staff/orders");
        assert.equal(staffBare.status, 401, "the queue needs a staff session");
        // A customer session is not a staff session, even though both are signed by HMAC.
        const staffWithCustomer = await jsonRequest(base, "/api/staff/orders", {token: secondToken});
        assert.equal(staffWithCustomer.status, 401);
        assert.equal(staffWithCustomer.body.code, "STAFF_SESSION");

        const staffWrong = await jsonRequest(base, "/api/staff/login", {
            method: "POST",
            body: {email: "boss@sohofi.test", password: "wrong password"}
        });
        assert.equal(staffWrong.status, 401);
        const staffLogin = await jsonRequest(base, "/api/staff/login", {
            method: "POST",
            body: {email: "boss@sohofi.test", password: "staff long password"}
        });
        assert.equal(staffLogin.status, 200);
        assert.equal(staffLogin.body.staff.role, "manager");
        assert.equal(staffLogin.body.staff.password_hash, undefined);
        const staffToken = staffLogin.body.token;

        const queue = await jsonRequest(base, "/api/staff/orders", {token: staffToken});
        assert.equal(queue.status, 200);
        assert.equal(queue.body.orders.length, 3, "three pending orders are waiting");
        assert.equal(queue.body.counts.pending, 3);
        assert.equal(queue.body.counts.queue, 3);
        assert.equal(queue.body.counts.delivered, 0);
        assert.equal(queue.body.orders.every((order) => order.status === "pending"), true);

        // Confirm the pickup account order, then ship and deliver it.
        const confirmed = await jsonRequest(base, `/api/staff/orders/${secondNumber}/confirm`, {
            method: "POST",
            token: staffToken,
            body: {}
        });
        assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
        assert.equal(confirmed.body.order.status, "confirmed");
        assert.equal(confirmed.body.order.reservation_expires_at, null, "confirmed orders no longer expire");
        const [frozenHolds] = await pool.execute(
            "SELECT status, expires_at FROM shop_stock_reservations WHERE order_id = ?",
            [confirmed.body.order.id]
        );
        assert.equal(frozenHolds.length, 1);
        assert.equal(frozenHolds[0].status, "reserved");
        assert.ok(new Date(`${frozenHolds[0].expires_at.toISOString().slice(0, 19)}Z`).getUTCFullYear() > 9000, "the hold is frozen far in the future");

        // Confirming twice is refused (nothing left to confirm).
        const reconfirm = await jsonRequest(base, `/api/staff/orders/${secondNumber}/confirm`, {
            method: "POST",
            token: staffToken,
            body: {}
        });
        assert.equal(reconfirm.status, 409);

        const shipped = await jsonRequest(base, `/api/staff/orders/${secondNumber}/ship`, {
            method: "POST",
            token: staffToken,
            body: {note: "Remis au livreur"}
        });
        assert.equal(shipped.status, 200, JSON.stringify(shipped.body));
        assert.equal(shipped.body.order.status, "shipped");

        const [[stockBefore]] = await pool.execute("SELECT remaining_stock FROM products WHERE id = 801");
        assert.equal(Number(stockBefore.remaining_stock), 10, "shipping does not move stock yet");
        const delivered = await jsonRequest(base, `/api/staff/orders/${secondNumber}/deliver`, {
            method: "POST",
            token: staffToken,
            body: {note: "Payée à la livraison"}
        });
        assert.equal(delivered.status, 200, JSON.stringify(delivered.body));
        assert.equal(delivered.body.order.status, "delivered");
        const [[stockAfter]] = await pool.execute("SELECT remaining_stock FROM products WHERE id = 801");
        assert.equal(Number(stockAfter.remaining_stock), 9, "delivery takes the reserved unit off the shelf once");
        const [consumedHolds] = await pool.execute(
            "SELECT status FROM shop_stock_reservations WHERE order_id = ?",
            [delivered.body.order.id]
        );
        assert.deepEqual(consumedHolds.map((hold) => hold.status), ["consumed"]);

        // The audit trail records who did what, in order.
        assert.deepEqual(
            delivered.body.order.events.map((event) => event.type),
            ["created", "confirmed", "shipped", "delivered"]
        );
        assert.equal(delivered.body.order.events[1].actor_name, "Boss One");
        assert.equal(delivered.body.order.events[2].note, "Remis au livreur");

        // A delivered order can no longer be cancelled; a pending one still can, releasing its hold.
        const cancelDelivered = await jsonRequest(base, `/api/staff/orders/${secondNumber}/cancel`, {
            method: "POST",
            token: staffToken,
            body: {}
        });
        assert.equal(cancelDelivered.status, 409);
        const cancelled = await jsonRequest(base, `/api/staff/orders/${firstNumber}/cancel`, {
            method: "POST",
            token: staffToken,
            body: {note: "Client injoignable"}
        });
        assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
        assert.equal(cancelled.body.order.status, "cancelled");
        const [releasedHolds] = await pool.execute(
            "SELECT status FROM shop_stock_reservations WHERE order_id = ?",
            [cancelled.body.order.id]
        );
        assert.equal(releasedHolds.every((hold) => hold.status === "released"), true);

        // Free-to-sell stock reflects both: the delivered unit is gone, the cancelled hold returned.
        const catalogAfter = await jsonRequest(base, "/api/shop/catalog?fresh=1");
        const liveProduct = catalogAfter.body.catalog.products.find((product) => product.id === 801);
        assert.equal(liveProduct.stock, 9, "catalogue reflects the staff stock change immediately");

        // Notes are appended without changing the status.
        const noted = await jsonRequest(base, `/api/staff/orders/${guestOrder.body.order.order_number}/note`, {
            method: "POST",
            token: staffToken,
            body: {note: "Rappeler avant 18h"}
        });
        assert.equal(noted.status, 200);
        assert.equal(noted.body.order.status, "pending");
        assert.equal(noted.body.order.events.at(-1).type, "note");
        assert.equal(noted.body.order.events.at(-1).note, "Rappeler avant 18h");
        const emptyNote = await jsonRequest(base, `/api/staff/orders/${guestOrder.body.order.order_number}/note`, {
            method: "POST",
            token: staffToken,
            body: {note: " "}
        });
        assert.equal(emptyNote.status, 400);

        // Queue filters: cancelled orders leave the queue and stay visible under their own filter.
        const queueAfter = await jsonRequest(base, "/api/staff/orders", {token: staffToken});
        assert.equal(queueAfter.body.counts.pending, 1);
        assert.equal(queueAfter.body.counts.delivered, 1);
        assert.equal(queueAfter.body.counts.cancelled, 1);
        assert.equal(queueAfter.body.counts.queue, 1);
        const cancelledList = await jsonRequest(base, "/api/staff/orders?status=cancelled", {token: staffToken});
        assert.deepEqual(cancelledList.body.orders.map((order) => order.order_number), [firstNumber]);
        const badFilter = await jsonRequest(base, "/api/staff/orders?status=nope", {token: staffToken});
        assert.equal(badFilter.status, 400);

        // Detail view carries items, customer contact and the address for packing.
        const detail = await jsonRequest(base, `/api/staff/orders/${secondNumber}`, {token: staffToken});
        assert.equal(detail.status, 200);
        assert.equal(detail.body.order.items[0].product_id, 801);
        assert.equal(detail.body.order.customer.name, "Sara Test");
        assert.equal(detail.body.order.customer.email, "sara@example.test");
        assert.equal((await jsonRequest(base, "/api/staff/orders/WEB-NOPE", {token: staffToken})).status, 404);

        // Signing out of the back office revokes the staff token for every staff route.
        const staffLogout = await jsonRequest(base, "/api/staff/logout", {method: "POST", token: staffToken});
        assert.equal(staffLogout.status, 200);
        assert.equal((await jsonRequest(base, "/api/staff/me", {token: staffToken})).status, 401);

        // Re-login, then a disabled account is refused even with a valid token.
        const relogin = await jsonRequest(base, "/api/staff/login", {
            method: "POST",
            body: {email: "boss@sohofi.test", password: "staff long password"}
        });
        const freshToken = relogin.body.token;
        assert.equal((await jsonRequest(base, "/api/staff/me", {token: freshToken})).status, 200);
        await pool.execute("UPDATE shop_staff_users SET is_active = 0 WHERE email = ?", ["boss@sohofi.test"]);
        assert.equal((await jsonRequest(base, "/api/staff/me", {token: freshToken})).status, 401);
        const disabledLogin = await jsonRequest(base, "/api/staff/login", {
            method: "POST",
            body: {email: "boss@sohofi.test", password: "staff long password"}
        });
        assert.equal(disabledLogin.status, 401);

        /* ---- 11. guest-order claim at sign-up ---- */
        const claimGuest = await jsonRequest(base, "/api/shop/orders", {
            method: "POST",
            body: {
                idempotency_key: "guest-claim-1",
                customer: {name: "Claim Shopper", phone: "0655555555", email: "Claim@Example.test"},
                delivery: {method: "pickup"},
                items: [{product_id: 802, quantity: 1}],
                expected_quote: {...quote(802, 1, 15, 0), delivery_method: "pickup"}
            }
        });
        assert.equal(claimGuest.status, 201, JSON.stringify(claimGuest.body));
        const claimSignup = await jsonRequest(base, "/api/shop/auth/signup", {
            method: "POST",
            body: {name: "Claim Shopper", email: "claim@example.test", phone: "0655555555", password: "claim long password"}
        });
        assert.equal(claimSignup.status, 201);
        assert.equal(claimSignup.body.claimed_orders, 1, "the guest order matched by e-mail is attached");
        const claimedList = await jsonRequest(base, "/api/shop/orders", {token: claimSignup.body.token});
        assert.equal(claimedList.body.orders.length, 1);
        assert.equal(claimedList.body.orders[0].order_number, claimGuest.body.order.order_number);
        const [claimedRow] = await pool.execute("SELECT customer_id FROM shop_orders WHERE order_number = ?", [
            claimGuest.body.order.order_number
        ]);
        assert.equal(claimedRow[0].customer_id, claimSignup.body.user.id);
    } finally {
        if (server) await closeServer(server);
        await pool.end();
    }
});
