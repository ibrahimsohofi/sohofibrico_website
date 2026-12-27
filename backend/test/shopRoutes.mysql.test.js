const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mysql = require("mysql2/promise");
const {ensureShopTables, registerShopRoutes} = require("../shop/shopRoutes");

const mysqlUrl = process.env.SHOP_TEST_MYSQL_URL;
const allowedDatabase = "sohofi_checkout_test";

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

const orderBody = ({productId, quantity = 1, unitPrice, key, name, phone, expected = quote(productId, quantity, unitPrice)}) => ({
    idempotency_key: key,
    customer: {name: name || "Checkout Test", phone: phone || "0612345678"},
    delivery: {method: "delivery", city: "Casablanca", address: "12 Rue Test"},
    items: [{product_id: productId, quantity}],
    expected_quote: expected
});

const listen = (app) => new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
});

const closeServer = (server) => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
});

const jsonRequest = async (baseUrl, path, init) => {
    const response = await fetch(`${baseUrl}${path}`, init);
    return {status: response.status, body: await response.json()};
};

test("MySQL checkout integration: quote validation, idempotency, reservations, locking, and rollback", {
    skip: !mysqlUrl && "Set SHOP_TEST_MYSQL_URL to the dedicated sohofi_checkout_test database to run MySQL-backed checkout tests",
    timeout: 30000
}, async (t) => {
    const parsedUrl = new URL(mysqlUrl);
    const database = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ""));
    assert.equal(database, allowedDatabase, "Refusing to modify any database except sohofi_checkout_test");

    process.env.SHOP_DELIVERY_FEE = "30";
    process.env.SHOP_FREE_DELIVERY_FROM = "500";
    process.env.SHOP_PICKUP_ENABLED = "1";
    process.env.SHOP_MAX_QTY_PER_LINE = "200";
    process.env.SHOP_RESERVATION_MINUTES = "15";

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
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_test_products_category (category_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.query(`CREATE TABLE sales (
            id INT AUTO_INCREMENT PRIMARY KEY,
            product_id INT NULL,
            quantity INT NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await pool.execute("INSERT INTO categories (id, name_fr) VALUES (1, 'Test')");
        await pool.execute(`INSERT INTO products (id, name_fr, category_id, selling_price, purchase_price, remaining_stock)
            VALUES (701, 'Test Product', 1, 100, 20, 10),
                   (702, 'Scarce Product', 1, 15, 5, 1),
                   (703, 'Rollback Product', 1, 20, 7, 3)`);
        await ensureShopTables(pool);

        const app = express();
        app.use(express.json());
        registerShopRoutes(app, () => pool);
        app.use((error, _req, res, _next) => res.status(500).json({error: error.message}));
        server = await listen(app);
        const baseUrl = `http://127.0.0.1:${server.address().port}`;

        await t.test("creates an atomic reservation and replays the same idempotency key", async () => {
            const before = await jsonRequest(baseUrl, "/api/shop/catalog?fresh=1");
            assert.equal(before.status, 200);
            assert.equal(before.body.catalog.products.find((product) => product.id === 701).stock, 10);

            const body = orderBody({productId: 701, unitPrice: 100, key: "integration-order-701"});
            const first = await jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
            });
            assert.equal(first.status, 201, JSON.stringify(first.body));
            assert.equal(first.body.order.total, 130);
            assert.equal(first.body.order.items.length, 1);

            const replay = await jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
            });
            assert.equal(replay.status, 200, JSON.stringify(replay.body));
            assert.equal(replay.body.replayed, true);
            assert.equal(replay.body.order.order_number, first.body.order.order_number);

            const [[counts]] = await pool.execute(`SELECT
                (SELECT COUNT(*) FROM shop_orders WHERE idempotency_key = ?) AS orders,
                (SELECT COUNT(*) FROM shop_order_items WHERE order_id = (SELECT id FROM shop_orders WHERE idempotency_key = ?)) AS line_count,
                (SELECT COUNT(*) FROM shop_stock_reservations WHERE order_id = (SELECT id FROM shop_orders WHERE idempotency_key = ?)) AS holds`,
            [body.idempotency_key, body.idempotency_key, body.idempotency_key]);
            assert.deepEqual([counts.orders, counts.line_count, counts.holds], [1, 1, 1]);

            const after = await jsonRequest(baseUrl, "/api/shop/catalog?fresh=1");
            assert.equal(after.body.catalog.products.find((product) => product.id === 701).stock, 9);
        });

        await t.test("returns the current authoritative quote before creating an order when price changes", async () => {
            await pool.execute("UPDATE products SET selling_price = 110 WHERE id = 701");
            const stale = orderBody({productId: 701, unitPrice: 100, key: "integration-quote-change"});
            const changed = await jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(stale)
            });
            assert.equal(changed.status, 409);
            assert.equal(changed.body.code, "QUOTE_CHANGED");
            assert.equal(changed.body.quote.total, 140);
            const [[notCreated]] = await pool.execute("SELECT COUNT(*) AS count FROM shop_orders WHERE idempotency_key = ?", [stale.idempotency_key]);
            assert.equal(notCreated.count, 0);

            stale.expected_quote = quote(701, 1, 110);
            const accepted = await jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(stale)
            });
            assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
            assert.equal(accepted.body.order.total, 140);
        });

        await t.test("serializes two concurrent orders for the last unit so only one reserves it", async () => {
            const makeRequest = (key, name, phone) => jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(orderBody({
                    productId: 702,
                    unitPrice: 15,
                    key,
                    name,
                    phone
                }))
            });
            const results = await Promise.all([
                makeRequest("integration-scarce-a", "Concurrent A", "0611111111"),
                makeRequest("integration-scarce-b", "Concurrent B", "0622222222")
            ]);
            assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
            const winner = results.find((result) => result.status === 201);
            const loser = results.find((result) => result.status === 409);
            assert.equal(winner.body.success, true);
            assert.equal(loser.body.error, "Stock insuffisant");
            assert.equal(loser.body.unavailable[0].available, 0);

            const [[counts]] = await pool.execute(`SELECT
                (SELECT COUNT(*) FROM shop_stock_reservations WHERE product_id = 702 AND status = 'reserved') AS holds,
                (SELECT SUM(quantity) FROM shop_stock_reservations WHERE product_id = 702 AND status = 'reserved') AS held_quantity`);
            assert.deepEqual([counts.holds, counts.held_quantity], [1, 1]);
        });

        await t.test("rolls order, line, and reservation back when the hold insert fails", async () => {
            await pool.query(`CREATE TRIGGER fail_test_hold BEFORE INSERT ON shop_stock_reservations
                FOR EACH ROW BEGIN
                    IF NEW.product_id = 703 THEN
                        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected test reservation failure';
                    END IF;
                END`);
            const body = orderBody({productId: 703, unitPrice: 20, key: "integration-rollback-703"});
            const failed = await jsonRequest(baseUrl, "/api/shop/orders", {
                method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
            });
            assert.equal(failed.status, 500);
            const [[counts]] = await pool.execute(`SELECT
                (SELECT COUNT(*) FROM shop_orders WHERE idempotency_key = ?) AS orders,
                (SELECT COUNT(*) FROM shop_order_items WHERE product_id = 703) AS line_count,
                (SELECT COUNT(*) FROM shop_stock_reservations WHERE product_id = 703) AS holds`,
            [body.idempotency_key]);
            assert.deepEqual([counts.orders, counts.line_count, counts.holds], [0, 0, 0]);
            await pool.query("DROP TRIGGER fail_test_hold");
        });
    } finally {
        if (server) await closeServer(server);
        await pool.end();
    }
});
