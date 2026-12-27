const test = require("node:test");
const assert = require("node:assert/strict");
const {
    activeReservationQuantities,
    availableStock,
    expectedQuoteMatches,
    normaliseOrder
} = require("../shop/shopRoutes");
const {shopSettings} = require("../shop/catalogRules");
const {reconcileCart, readStoredValue, writeStoredValue, removeStoredValue} = require("../../src/lib/shopBrowserState.mjs");

const validOrder = (items) => ({
    customer: {name: "Test Customer", phone: "+212 612 345 678"},
    delivery: {method: "delivery", city: "Casablanca", address: "12 Rue Test"},
    items
});

test("free-to-sell availability subtracts active holds and never goes below zero", () => {
    assert.equal(availableStock(8, 3), 5);
    assert.equal(availableStock(2, 3), 0);
    assert.equal(availableStock(null, 0), 0);
});

test("duplicate product lines are aggregated before reservation validation", () => {
    const parsed = normaliseOrder(validOrder([
        {product_id: 17, quantity: 2},
        {product_id: 17, quantity: 3},
        {product_id: 9, quantity: 1}
    ]), shopSettings({}));

    assert.equal(parsed.error, undefined);
    assert.equal(parsed.value.quantities.get(17), 5);
    assert.equal(parsed.value.quantities.get(9), 1);
});

test("same order body has a stable idempotency fingerprint independent of line order", () => {
    const first = normaliseOrder(validOrder([
        {product_id: 17, quantity: 2},
        {product_id: 9, quantity: 1}
    ]), shopSettings({}));
    const replay = normaliseOrder(validOrder([
        {product_id: 9, quantity: 1},
        {product_id: 17, quantity: 2}
    ]), shopSettings({}));

    assert.equal(first.value.requestHash, replay.value.requestHash);
});

test("expected quote is normalized and excluded from the order idempotency fingerprint", () => {
    const settings = shopSettings({});
    const body = validOrder([{product_id: 17, quantity: 2}]);
    body.idempotency_key = "retry-key";
    body.expected_quote = {
        delivery_method: "delivery",
        items: [{product_id: 17, quantity: 2, unit_price: 100}],
        subtotal: 200,
        delivery_fee: 30,
        total: 230
    };
    const parsed = normaliseOrder(body, settings);
    assert.equal(parsed.error, undefined);
    assert.equal(parsed.value.expectedQuote.quantities.get(17).quantity, 2);
    assert.equal(parsed.value.expectedQuote.quantities.get(17).unitPrice, 100);

    const withoutQuote = normaliseOrder({...body, expected_quote: undefined}, settings);
    assert.equal(parsed.value.requestHash, withoutQuote.value.requestHash);
});

test("server quote comparison detects changed price, delivery fee, or total", () => {
    const parsed = normaliseOrder({
        ...validOrder([{product_id: 17, quantity: 2}]),
        expected_quote: {
            delivery_method: "delivery",
            items: [{product_id: 17, quantity: 2, unit_price: 100}],
            subtotal: 200,
            delivery_fee: 30,
            total: 230
        }
    }, shopSettings({}));
    const expected = parsed.value.expectedQuote;
    const lines = [{product_id: 17, quantity: 2, unit_price: 100, line_total: 200}];

    assert.equal(expectedQuoteMatches(expected, "delivery", lines, 200, 30, 230), true);
    assert.equal(expectedQuoteMatches(expected, "delivery", [{...lines[0], unit_price: 110}], 220, 30, 250), false);
    assert.equal(expectedQuoteMatches(expected, "delivery", lines, 200, 40, 240), false);
    assert.equal(expectedQuoteMatches(expected, "pickup", lines, 200, 0, 200), false);
});

test("malformed expected quote and non-object order bodies are rejected", () => {
    const settings = shopSettings({});
    assert.equal(normaliseOrder(null, settings).field, "body");
    assert.equal(normaliseOrder({...validOrder([{product_id: 17, quantity: 1}]), expected_quote: {items: []}}, settings).field, "expected_quote");
});

test("signed-in orders take their identity from the account and carry its id", () => {
    const settings = shopSettings({});
    // The storefront does not have to resend contact details: the account supplies them.
    const body = {...validOrder([{product_id: 17, quantity: 2}]), customer: {name: "", phone: "", email: ""}};
    const parsed = normaliseOrder(body, settings, {id: 9, name: "Sara Test", email: " Sara@Example.MA ", phone: "+212 612 345 678"});

    assert.equal(parsed.error, undefined);
    assert.equal(parsed.value.customerId, 9);
    assert.equal(parsed.value.name, "Sara Test");
    assert.equal(parsed.value.phone, "0612345678");
    assert.equal(parsed.value.email, "sara@example.ma");
});

test("an account without a phone on file still needs the delivery phone", () => {
    const account = {id: 9, name: "Sara Test", email: "sara@example.ma", phone: null};
    const withPhone = normaliseOrder(validOrder([{product_id: 17, quantity: 1}]), shopSettings({}), account);
    assert.equal(withPhone.error, undefined);
    assert.equal(withPhone.value.phone, "0612345678");

    const withoutPhone = normaliseOrder(
        {...validOrder([{product_id: 17, quantity: 1}]), customer: {name: "Sara Test", phone: ""}},
        shopSettings({}),
        account
    );
    assert.equal(withoutPhone.field, "phone");
});

test("guest orders stay unlinked and guests may still order without an e-mail", () => {
    const guest = normaliseOrder({...validOrder([{product_id: 17, quantity: 1}]), customer: {name: "Guest Buyer", phone: "0612345678"}}, shopSettings({}));
    assert.equal(guest.error, undefined);
    assert.equal(guest.value.customerId, null);
    assert.equal(guest.value.email, null);
});

test("the idempotency fingerprint distinguishes a guest order from an account order", () => {
    const settings = shopSettings({});
    const body = validOrder([{product_id: 17, quantity: 2}]);
    const guest = normaliseOrder(body, settings);
    const account = normaliseOrder(body, settings, {id: 4, name: "Test Customer", email: "test@example.ma", phone: "0612345678"});
    assert.equal(account.error, undefined);
    assert.notEqual(guest.value.requestHash, account.value.requestHash);
});

test("reservation TTL defaults to 15 minutes and is clamped to 1–120", () => {
    assert.equal(shopSettings({}).reservation_minutes, 15);
    assert.equal(shopSettings({SHOP_RESERVATION_MINUTES: "0"}).reservation_minutes, 1);
    assert.equal(shopSettings({SHOP_RESERVATION_MINUTES: "999"}).reservation_minutes, 120);
});

test("active reservation lookup uses database UTC expiry and only reserved rows", async () => {
    let sql = "";
    let params;
    const executor = {
        async execute(query, values) {
            sql = query;
            params = values;
            return [[{product_id: 4, reserved_quantity: "2"}], []];
        }
    };

    const result = await activeReservationQuantities(executor, [4, 8]);
    assert.match(sql, /r\.expires_at > UTC_TIMESTAMP\(\)/);
    assert.match(sql, /r\.status = 'reserved'/);
    assert.deepEqual(params, [4, 8]);
    assert.equal(result.get(4), 2);
});

test("live catalogue reconciliation updates price and stock and requires review for fee changes", () => {
    const previous = {
        settings: {delivery_fee: 30, free_delivery_from: 500, pickup_enabled: true, max_quantity_per_line: 200},
        products: [{id: 4, price: 10, stock: 8}]
    };
    const fresh = {
        settings: {delivery_fee: 35, free_delivery_from: 500, pickup_enabled: true, max_quantity_per_line: 200},
        products: [{id: 4, price: 12, stock: 2}]
    };
    const result = reconcileCart([{product: previous.products[0], quantity: 3}], previous, fresh);

    assert.equal(result.changed, true);
    assert.equal(result.changes.priceChanged, 1);
    assert.equal(result.changes.stockChanged, 1);
    assert.equal(result.changes.quantityReduced, 1);
    assert.equal(result.changes.deliveryChanged, true);
    assert.equal(result.cart[0].product.price, 12);
    assert.equal(result.cart[0].quantity, 2);
});

test("browser storage helpers fall back safely when a storage implementation throws", () => {
    const blocked = {
        getItem() { throw new Error("blocked"); },
        setItem() { throw new Error("blocked"); },
        removeItem() { throw new Error("blocked"); }
    };
    const working = {
        values: new Map(),
        getItem(key) { return this.values.get(key) ?? null; },
        setItem(key, value) { this.values.set(key, value); },
        removeItem(key) { this.values.delete(key); }
    };
    assert.equal(writeStoredValue("attempt", "key", [blocked, working]), true);
    assert.equal(readStoredValue("attempt", [blocked, working]), "key");
    assert.equal(removeStoredValue("attempt", [blocked, working]), true);
    assert.equal(readStoredValue("attempt", [working]), null);
    assert.equal(readStoredValue("missing", [blocked]), null);
    assert.equal(writeStoredValue("attempt", "key", [blocked]), false);
    assert.equal(removeStoredValue("attempt", [blocked]), false);
});
