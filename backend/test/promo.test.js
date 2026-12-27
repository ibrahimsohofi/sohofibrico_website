const test = require("node:test");
const assert = require("node:assert/strict");
const {
    normalisePromoCode,
    normalisePromoValue,
    promoFromRow,
    promoStatus,
    promoDiscount
} = require("../shop/promo");
const {normaliseStockAlert} = require("../shop/stockAlerts");

const promo = (overrides = {}) => ({
    id: 1,
    code: "BIENVENUE10",
    kind: "percent",
    value: 10,
    min_subtotal: 0,
    max_uses: null,
    used_count: 0,
    starts_at: null,
    ends_at: null,
    is_active: true,
    ...overrides
});

test("promo codes are trimmed, uppercased and shape-checked", () => {
    assert.equal(normalisePromoCode(" bienvenue10 "), "BIENVENUE10");
    assert.equal(normalisePromoCode("ete-2027_2"), "ETE-2027_2");
    assert.equal(normalisePromoCode("ab"), "");
    assert.equal(normalisePromoCode("bad code!"), "");
    assert.equal(normalisePromoCode(null), "");
    assert.equal(normalisePromoCode("x".repeat(41)), "");
});

test("promo values are validated per kind", () => {
    assert.deepEqual(normalisePromoValue("percent", "10"), {value: 10});
    assert.deepEqual(normalisePromoValue("fixed", "50.5"), {value: 50.5});
    assert.match(normalisePromoValue("percent", "101").error, /100/);
    assert.match(normalisePromoValue("fixed", "0").error, /invalide/i);
    assert.match(normalisePromoValue("bogus", "10").error, /percent ou fixed/);
    assert.match(normalisePromoValue("fixed", "abc").error, /invalide/i);
});

test("database rows become plain promos with UTC dates", () => {
    const row = {
        id: "3",
        code: "REMISE50",
        kind: "fixed",
        value: "50.00",
        min_subtotal: "200.00",
        max_uses: "100",
        used_count: "2",
        starts_at: "2026-12-01 08:00:00",
        ends_at: null,
        is_active: 1
    };
    const parsed = promoFromRow(row);
    assert.equal(parsed.value, 50);
    assert.equal(parsed.kind, "fixed");
    assert.equal(parsed.min_subtotal, 200);
    assert.equal(parsed.max_uses, 100);
    assert.equal(parsed.used_count, 2);
    assert.equal(new Date(parsed.starts_at).toISOString(), "2026-12-01T08:00:00.000Z");
    assert.equal(parsed.ends_at, null);
    assert.equal(parsed.is_active, true);
    assert.equal(promoFromRow({...row, is_active: 0}).is_active, false);
});

test("status covers inactive, window, usage and minimum subtotal", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    assert.deepEqual(promoStatus(promo(), 500, now), {ok: true});
    assert.equal(promoStatus(null, 500, now).code, "PROMO_INVALID");
    assert.equal(promoStatus(promo({is_active: false}), 500, now).code, "PROMO_INVALID");
    assert.equal(promoStatus(promo({starts_at: "2026-12-28T00:00:00Z"}), 500, now).code, "PROMO_INVALID");
    assert.equal(promoStatus(promo({ends_at: "2026-12-26T00:00:00Z"}), 500, now).code, "PROMO_EXPIRED");
    assert.equal(promoStatus(promo({ends_at: "2026-12-28T00:00:00Z"}), 500, now).ok, true);
    assert.equal(promoStatus(promo({max_uses: 5, used_count: 5}), 500, now).code, "PROMO_USED_UP");
    assert.equal(promoStatus(promo({max_uses: 5, used_count: 4}), 500, now).ok, true);
    const min = promoStatus(promo({min_subtotal: 200}), 150, now);
    assert.equal(min.code, "PROMO_MIN_SUBTOTAL");
    assert.equal(min.min_subtotal, 200);
    assert.equal(promoStatus(promo({min_subtotal: 200}), 200, now).ok, true);
});

test("discount arithmetic never exceeds the subtotal", () => {
    assert.equal(promoDiscount(promo({kind: "percent", value: 10}), 250), 25);
    assert.equal(promoDiscount(promo({kind: "percent", value: 33.4}), 99.99), 33.4);
    assert.equal(promoDiscount(promo({kind: "fixed", value: 50}), 250), 50);
    assert.equal(promoDiscount(promo({kind: "fixed", value: 500}), 250), 250);
    assert.equal(promoDiscount(promo({kind: "percent", value: 100}), 250), 250);
    assert.equal(promoDiscount(promo(), 0), 0);
    assert.equal(promoDiscount(null, 250), 0);
});

test("a stock alert needs a product and at least one valid contact", () => {
    const ok = normaliseStockAlert({product_id: 16, email: " Client@Example.MA ", phone: "06 12 34 56 78", language: "ar"});
    assert.equal(ok.value.productId, 16);
    assert.equal(ok.value.email, "client@example.ma");
    assert.equal(ok.value.phone, "0612345678");
    assert.equal(ok.value.language, "ar");
    assert.equal(normaliseStockAlert({product_id: 16, email: "a@b.co"}).value.phone, null);
    assert.equal(normaliseStockAlert({product_id: 16, phone: "0612345678"}).value.email, null);
    assert.equal(normaliseStockAlert({product_id: 16, language: "xx", email: "a@b.co"}).value.language, "fr");
    assert.deepEqual(normaliseStockAlert({product_id: "x", email: "a@b.co"}), {error: "Produit invalide", field: "product_id"});
    assert.deepEqual(normaliseStockAlert({product_id: 16}), {error: "E-mail ou téléphone requis", field: "email"});
    assert.deepEqual(normaliseStockAlert({product_id: 16, email: "nope"}), {error: "E-mail invalide", field: "email"});
    assert.deepEqual(normaliseStockAlert({product_id: 16, phone: "12345"}), {
        error: "Numéro de téléphone invalide",
        field: "phone"
    });
    assert.deepEqual(normaliseStockAlert(null), {error: "Demande invalide", field: "body"});
});
