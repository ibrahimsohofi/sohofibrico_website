const test = require("node:test");
const assert = require("node:assert/strict");
const {expireShopReservations, autoCancelPending} = require("../shop/shopRoutes");

/** Fake pool that records every statement the expiry worker sends. */
const fakePool = (dueOrders) => {
    const statements = [];
    const run = async (sql, params = []) => {
        const statement = sql.replace(/\s+/g, " ").trim();
        statements.push({statement, params});
        if (/^SELECT o\.id FROM shop_orders o/i.test(statement)) {
            return [dueOrders.map((id) => ({id})), []];
        }
        return [{affectedRows: 1}, []];
    };
    const connection = {
        execute: run,
        beginTransaction: async () => {},
        commit: async () => statements.push({statement: "COMMIT", params: []}),
        rollback: async () => statements.push({statement: "ROLLBACK", params: []}),
        release: () => {}
    };
    return {pool: {getConnection: async () => connection}, statements};
};

test("the expiry policy is off unless SHOP_AUTO_CANCEL_PENDING=1", () => {
    assert.equal(autoCancelPending({}), false);
    assert.equal(autoCancelPending({SHOP_AUTO_CANCEL_PENDING: "0"}), false);
    assert.equal(autoCancelPending({SHOP_AUTO_CANCEL_PENDING: "true"}), false);
    assert.equal(autoCancelPending({SHOP_AUTO_CANCEL_PENDING: "1"}), true);
});

test("a lapsed hold releases its units but keeps the order pending by default", async () => {
    const {pool, statements} = fakePool([7]);
    const count = await expireShopReservations(pool, 100, {env: {}});
    assert.equal(count, 1);
    const sql = statements.map((entry) => entry.statement);
    // Only orders that still hold a reserved row are due, so a released order is not revisited.
    assert.match(sql[0], /EXISTS \(SELECT 1 FROM shop_stock_reservations r/);
    assert.ok(sql.some((line) => /^UPDATE shop_stock_reservations SET status = 'expired'/.test(line)));
    assert.ok(!sql.some((line) => /^UPDATE shop_orders SET status = 'cancelled'/.test(line)));
    const event = statements.find((entry) => /INSERT INTO shop_order_events/.test(entry.statement));
    assert.equal(event.params[1], "expired");
    assert.match(event.params[2], /commande maintenue en attente/);
    assert.equal(sql[sql.length - 1], "COMMIT");
});

test("SHOP_AUTO_CANCEL_PENDING=1 cancels the order when its hold lapses", async () => {
    const {pool, statements} = fakePool([7]);
    await expireShopReservations(pool, 100, {env: {SHOP_AUTO_CANCEL_PENDING: "1"}});
    const sql = statements.map((entry) => entry.statement);
    assert.ok(sql.some((line) => /^UPDATE shop_orders SET status = 'cancelled'/.test(line)));
    const event = statements.find((entry) => /INSERT INTO shop_order_events/.test(entry.statement));
    assert.equal(event.params[1], "expired");
    assert.equal(event.params[2], "Stock hold expired");
});

test("nothing is written when no order is due", async () => {
    const {pool, statements} = fakePool([]);
    const count = await expireShopReservations(pool, 100, {env: {}});
    assert.equal(count, 0);
    assert.equal(statements.filter((entry) => entry.statement !== "COMMIT").length, 1);
});
