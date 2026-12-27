const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const express = require("express");
const {registerShopRoutes} = require("../shop/shopRoutes");

const AUTHSECRET = "0123456789abcdef0123456789abcdef";

/** In-memory stand-in for the order tables: only the statements the cancel route sends. */
const createFakeDb = () => {
    const orders = [];
    const items = [];
    const holds = [];
    const events = [];
    const customers = [];
    let nextOrderId = 1;
    let nextEventId = 1;

    const execute = async (sql, params = []) => {
        const statement = sql.replace(/\s+/g, " ").trim();
        if (/^SELECT \* FROM shop_orders WHERE order_number = \? LIMIT 1 FOR UPDATE/i.test(statement)) {
            return [orders.filter((order) => order.order_number === params[0]).map((order) => ({...order})), []];
        }
        if (/^SELECT \* FROM shop_orders WHERE id = \? LIMIT 1/i.test(statement)) {
            return [orders.filter((order) => order.id === Number(params[0])).map((order) => ({...order})), []];
        }
        if (/^SELECT \* FROM shop_order_items WHERE order_id = \? ORDER BY id/i.test(statement)) {
            return [items.filter((item) => item.order_id === Number(params[0])).map((item) => ({...item})), []];
        }
        if (/^UPDATE shop_stock_reservations SET status = 'released' WHERE order_id = \? AND status = 'reserved'/i.test(statement)) {
            let changed = 0;
            for (const hold of holds) {
                if (hold.order_id === Number(params[0]) && hold.status === "reserved") {
                    hold.status = "released";
                    changed += 1;
                }
            }
            return [{affectedRows: changed}, []];
        }
        if (/^UPDATE shop_orders SET status = 'cancelled', reservation_expires_at = NULL WHERE id = \?/i.test(statement)) {
            const order = orders.find((row) => row.id === Number(params[0]));
            if (order) {
                order.status = "cancelled";
                order.reservation_expires_at = null;
            }
            return [{affectedRows: order ? 1 : 0}, []];
        }
        if (/^INSERT INTO shop_order_events/i.test(statement)) {
            const [orderId, type, note, actorId, actorName] = params;
            events.push({id: nextEventId++, order_id: Number(orderId), type, note, actor_id: actorId, actor_name: actorName});
            return [{insertId: nextEventId - 1, affectedRows: 1}, []];
        }
        if (/^SELECT \* FROM shop_customers WHERE id = \? LIMIT 1/i.test(statement)) {
            return [customers.filter((row) => row.id === Number(params[0])), []];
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
        orders,
        items,
        holds,
        events,
        customers,
        addOrder({status = "pending", phone = "0612345678", customerId = null, email = "sara@example.ma", expiresAt = "2099-01-01 00:00:00"} = {}) {
            const order = {
                id: nextOrderId++,
                order_number: `WEB-261227-CANCEL${nextOrderId}`,
                status,
                customer_name: "Sara Test",
                customer_phone: phone,
                customer_email: email,
                customer_id: customerId,
                delivery_method: "delivery",
                city: "Casablanca",
                address: "12 Rue du Test",
                notes: null,
                payment_method: "cash_on_delivery",
                language: "fr",
                subtotal: 230,
                delivery_fee: 30,
                total: 260,
                reservation_expires_at: expiresAt,
                created_at: new Date("2026-12-27T10:00:00Z"),
                updated_at: new Date("2026-12-27T10:00:00Z")
            };
            orders.push(order);
            items.push({id: items.length + 1, order_id: order.id, product_id: 801, product_name: "Product", unit_price: 115, quantity: 2, line_total: 230});
            holds.push({id: holds.length + 1, order_id: order.id, product_id: 801, quantity: 2, status: "reserved", expires_at: expiresAt});
            return order;
        }
    };
};

const withServer = async (db, env, run) => {
    const app = express();
    app.use(express.json());
    registerShopRoutes(app, () => db.pool, {env});
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        await run(base);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
};

const cancel = (base, number, body = {}, token) =>
    fetch(`${base}/api/shop/orders/${number}/cancel`, {
        method: "POST",
        headers: {"Content-Type": "application/json", ...(token ? {Authorization: `Bearer ${token}`} : {})},
        body: JSON.stringify(body)
    });

test("a guest cancels their own pending order with the phone used to place it", async () => {
    const db = createFakeDb();
    const order = db.addOrder();
    await withServer(db, {}, async (base) => {
        const noPhone = await cancel(base, order.order_number, {});
        assert.equal(noPhone.status, 400);
        assert.equal((await noPhone.json()).field, "phone");

        const wrongPhone = await cancel(base, order.order_number, {phone: "0699999999"});
        assert.equal(wrongPhone.status, 404, "another phone must not reveal or cancel the order");
        assert.equal(db.orders[0].status, "pending");

        const ok = await cancel(base, order.order_number, {phone: "+212 6 12 34 56 78"});
        assert.equal(ok.status, 200);
        const body = await ok.json();
        assert.equal(body.success, true);
        assert.equal(body.order.status, "cancelled");
        assert.equal(body.order.items.length, 1);
        assert.equal(db.orders[0].status, "cancelled");
        assert.equal(db.orders[0].reservation_expires_at, null, "no hold deadline survives a cancellation");
        assert.equal(db.holds[0].status, "released", "the stock hold is released immediately");
        const cancelledEvent = db.events.find((event) => event.type === "cancelled");
        assert.ok(cancelledEvent);
        assert.equal(cancelledEvent.actor_id, null, "customer actions carry no staff actor");
        assert.match(cancelledEvent.note, /client/);
    });
});

test("a signed-in shopper cancels with their session, and only for orders on that account", async () => {
    const db = createFakeDb();
    db.customers.push({id: 7, name: "Sara Test", email: "sara@example.ma", phone: "0612345678", token_version: 1});
    const mine = db.addOrder({customerId: 7});
    const someoneElse = db.addOrder({customerId: 8, phone: "0688888888"});
    const guestOrder = db.addOrder({customerId: null});
    const token = require("../shop/authCore").signToken({typ: "customer", sub: 7, ver: 1}, AUTHSECRET, 3600);

    await withServer(db, {SHOP_AUTH_SECRET: AUTHSECRET}, async (base) => {
        // No phone in the body: the token is the proof.
        const ok = await cancel(base, mine.order_number, {}, token);
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).order.status, "cancelled");
        assert.match(db.events.find((event) => event.order_id === mine.id && event.type === "cancelled").note, /compte/);

        const other = await cancel(base, someoneElse.order_number, {}, token);
        assert.equal(other.status, 404);
        assert.equal(db.orders.find((row) => row.id === someoneElse.id).status, "pending");

        // An order no account has claimed yet (placed as a guest) can still be cancelled with its
        // phone while signed in — e.g. an order placed before the shopper created their account.
        const guestWithToken = await cancel(base, guestOrder.order_number, {phone: "0612345678"}, token);
        assert.equal(guestWithToken.status, 200);
        assert.equal((await guestWithToken.json()).order.status, "cancelled");

        // The phone of an order attached to another account never unlocks it.
        const otherWithPhone = await cancel(base, someoneElse.order_number, {phone: "0688888888"}, token);
        assert.equal(otherWithPhone.status, 404);
        assert.equal(db.orders.find((row) => row.id === someoneElse.id).status, "pending");

        // A stale token answers SESSION_EXPIRED so the storefront can drop it.
        const stale = await cancel(base, mine.order_number, {}, `${token}tampered`);
        assert.equal(stale.status, 401);
        assert.equal((await stale.json()).code, "SESSION_EXPIRED");
    });
});

test("only pending orders can be cancelled by the customer", async () => {
    const db = createFakeDb();
    for (const status of ["confirmed", "shipped", "delivered", "cancelled"]) {
        const order = db.addOrder({status});
        await withServer(db, {}, async (base) => {
            const res = await cancel(base, order.order_number, {phone: "0612345678"});
            assert.equal(res.status, 409, status);
            const body = await res.json();
            assert.equal(body.code, "NOT_CANCELLABLE");
            assert.match(body.error, /annul/i);
            assert.equal(db.orders.find((row) => row.id === order.id).status, status, "the status is untouched");
            assert.equal(db.holds.filter((hold) => hold.order_id === order.id)[0].status, "reserved");
        });
    }
});

test("cancelling twice is refused and an unknown order answers 404", async () => {
    const db = createFakeDb();
    const order = db.addOrder();
    await withServer(db, {}, async (base) => {
        assert.equal((await cancel(base, order.order_number, {phone: "0612345678"})).status, 200);
        const again = await cancel(base, order.order_number, {phone: "0612345678"});
        assert.equal(again.status, 409);
        assert.equal((await again.json()).code, "NOT_CANCELLABLE");
        assert.equal((await cancel(base, "WEB-NOPE-00000", {phone: "0612345678"})).status, 404);
        assert.equal(db.events.filter((event) => event.type === "cancelled").length, 1, "one audit event only");
    });
});

test("the cancellation is confirmed to the customer on every configured channel", async () => {
    const db = createFakeDb();
    const order = db.addOrder();
    const received = [];
    const gateway = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk;
        });
        req.on("end", () => {
            received.push(JSON.parse(body));
            res.writeHead(200, {"Content-Type": "application/json"});
            res.end('{"ok":true}');
        });
    });
    gateway.listen(0, "127.0.0.1");
    await once(gateway, "listening");
    const env = {SHOP_WHATSAPP_WEBHOOK_URL: `http://127.0.0.1:${gateway.address().port}/send`, SHOP_STOREFRONT_URL: "https://shop.example.ma"};
    try {
        await withServer(db, env, async (base) => {
            const res = await cancel(base, order.order_number, {phone: "0612345678"});
            assert.equal(res.status, 200);
            const body = await res.json();
            // No e-mail provider is configured here: WhatsApp is the one channel that goes out.
            assert.deepEqual(body.notifications, [{channel: "whatsapp", ok: true, to: "0612345678"}]);
            assert.equal(received.length, 1);
            assert.equal(received[0].to, "+212612345678");
            assert.equal(received[0].kind, "order_status");
            assert.equal(received[0].status, "cancelled");
            assert.match(received[0].text, new RegExp(order.order_number));
            assert.match(received[0].text, /annulée/);
            assert.match(received[0].text, /https:\/\/shop\.example\.ma\/commandes/);
            const notified = db.events.filter((event) => event.type === "notified");
            assert.equal(notified.length, 1);
            assert.match(notified[0].note, /WhatsApp envoyé au client/);
        });
    } finally {
        await new Promise((resolve) => gateway.close(resolve));
    }
});
