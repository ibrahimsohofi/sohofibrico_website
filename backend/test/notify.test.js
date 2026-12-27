const test = require("node:test");
const assert = require("node:assert/strict");
const {once} = require("node:events");
const http = require("node:http");
const {
    emailConfigured,
    whatsappConfigured,
    toE164,
    sendEmail,
    sendWhatsapp,
    orderStatusCopy,
    notifyOrderStatus,
    outcomeNote
} = require("../shop/notify");

const ENV_RESEND = {
    RESEND_API_KEY: "re_test_key",
    SHOP_EMAIL_FROM: "SOHOFI BRICO <no-reply@sohofi.ma>",
    SHOP_STOREFRONT_URL: "https://shop.example.ma/"
};
const ENV_WHATSAPP = {SHOP_WHATSAPP_WEBHOOK_URL: "https://wa-gateway.example.ma/send"};

const order = (overrides = {}) => ({
    order_number: "WEB-261227-ABCDE",
    status: "confirmed",
    customer_name: "Sara Test",
    customer_email: "sara@example.ma",
    customer_phone: "0612345678",
    language: "fr",
    delivery_method: "delivery",
    city: "Casablanca",
    address: "12 Rue du Test",
    total: 230,
    ...overrides
});

/** Local HTTP stub that records every request and answers with `status`. */
const stub = async (status = 200) => {
    const received = [];
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk;
        });
        req.on("end", () => {
            received.push({method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body || "{}")});
            res.writeHead(status, {"Content-Type": "application/json"});
            res.end(status < 400 ? '{"id":"ok"}' : '{"error":"boom"}');
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return {
        url: `http://127.0.0.1:${server.address().port}`,
        received,
        close: () => new Promise((resolve) => server.close(resolve))
    };
};

test("channels are only configured when both the key and the sender are present", () => {
    assert.equal(emailConfigured({}), false);
    assert.equal(emailConfigured({RESEND_API_KEY: "re_x"}), false);
    assert.equal(emailConfigured({SHOP_EMAIL_FROM: "Shop <a@b.co>"}), false);
    assert.equal(emailConfigured({RESEND_API_KEY: "re_x", SHOP_EMAIL_FROM: "Shop <a@b.co>"}), true);
    // The reset sender name is still accepted for older configurations.
    assert.equal(emailConfigured({RESEND_API_KEY: "re_x", SHOP_RESET_FROM: "Shop <a@b.co>"}), true);
    assert.equal(whatsappConfigured({}), false);
    assert.equal(whatsappConfigured(ENV_WHATSAPP), true);
});

test("Moroccan phone numbers convert to E.164 for the WhatsApp gateway", () => {
    assert.equal(toE164("0612345678"), "+212612345678");
    assert.equal(toE164("+212 6 12 34 56 78"), "+212612345678");
    assert.equal(toE164("00212 612345678"), "+212612345678");
    assert.equal(toE164("12345"), null);
    assert.equal(toE164(""), null);
});

test("order-status copy is written in the order's language and carries the tracking link", () => {
    const fr = orderStatusCopy(order(), "confirmed", {SHOP_STOREFRONT_URL: "https://shop.example.ma/"});
    assert.match(fr.subject, /WEB-261227-ABCDE/);
    assert.match(fr.subject, /confirmée/);
    assert.match(fr.text, /Sara Test/);
    assert.match(fr.text, /230 DH/);
    assert.match(fr.text, /12 Rue du Test, Casablanca/);
    assert.match(fr.text, /https:\/\/shop\.example\.ma\/commandes/);
    assert.match(fr.html, /Suivre ma commande/);

    const pickup = orderStatusCopy(order({delivery_method: "pickup"}), "shipped", {});
    assert.match(pickup.text, /retirer en magasin/);
    assert.doesNotMatch(pickup.text, /Adresse de livraison/);

    const cancelled = orderStatusCopy(order(), "cancelled", {});
    assert.match(cancelled.subject, /annulée/);

    const ar = orderStatusCopy(order({language: "ar"}), "shipped", {SHOP_STOREFRONT_URL: "https://shop.example.ma"});
    assert.equal(ar.lang, "ar");
    assert.match(ar.subject, /سهوفي بريكو/);
    assert.match(ar.text, /WEB-261227-ABCDE/);
    assert.match(ar.text, /في طريقه/);
    assert.match(ar.text, /https:\/\/shop\.example\.ma\/commandes/);

    assert.equal(orderStatusCopy(order(), "pending", {}), null, "pending orders are not announced");
});

test("sendEmail posts the Resend payload and reports provider failures", async () => {
    const okStub = await stub(200);
    const failStub = await stub(500);
    const originalError = console.error;
    console.error = () => {};
    try {
        const ok = await sendEmail(
            {to: "sara@example.ma", subject: "Sujet", text: "Texte", html: "<p>Texte</p>"},
            {...ENV_RESEND, RESEND_API_BASE: okStub.url}
        );
        assert.deepEqual(ok, {ok: true});
        assert.equal(okStub.received.length, 1);
        assert.equal(okStub.received[0].url, "/emails");
        assert.equal(okStub.received[0].headers.authorization, "Bearer re_test_key");
        assert.deepEqual(okStub.received[0].body.to, ["sara@example.ma"]);
        assert.equal(okStub.received[0].body.from, "SOHOFI BRICO <no-reply@sohofi.ma>");

        const failed = await sendEmail({to: "sara@example.ma", subject: "x", text: "y"}, {...ENV_RESEND, RESEND_API_BASE: failStub.url});
        assert.deepEqual(failed, {ok: false, reason: "http_500"});

        const unconfigured = await sendEmail({to: "sara@example.ma", subject: "x", text: "y"}, {});
        assert.deepEqual(unconfigured, {ok: false, reason: "not_configured"});
    } finally {
        console.error = originalError;
        await okStub.close();
        await failStub.close();
    }
});

test("sendWhatsapp posts the gateway payload with an E.164 number and rejects bad phones", async () => {
    const okStub = await stub(200);
    const env = {SHOP_WHATSAPP_WEBHOOK_URL: `${okStub.url}/send`};
    const ok = await sendWhatsapp({to: "0612345678", text: "Bonjour", kind: "order_status", data: {order_number: "WEB-1", status: "shipped"}}, env);
    assert.deepEqual(ok, {ok: true});
    assert.equal(okStub.received[0].url, "/send");
    assert.deepEqual(okStub.received[0].body, {
        kind: "order_status",
        to: "+212612345678",
        phone: "0612345678",
        text: "Bonjour",
        site: "SOHOFIBRICO",
        order_number: "WEB-1",
        status: "shipped"
    });
    assert.deepEqual(await sendWhatsapp({to: "12345", text: "x", kind: "order_status"}, env), {ok: false, reason: "invalid_phone"});
    assert.deepEqual(await sendWhatsapp({to: "0612345678", text: "x", kind: "order_status"}, {}), {ok: false, reason: "not_configured"});
    await okStub.close();
});

test("notifyOrderStatus fans out to every configured channel the order has contact for", async () => {
    const resend = await stub(200);
    const gateway = await stub(200);
    const env = {
        ...ENV_RESEND,
        RESEND_API_BASE: resend.url,
        SHOP_WHATSAPP_WEBHOOK_URL: `${gateway.url}/send`
    };
    const outcomes = await notifyOrderStatus(order(), "shipped", env);
    assert.equal(outcomes.length, 2);
    assert.deepEqual(
        outcomes.map((outcome) => [outcome.channel, outcome.ok]),
        [[ "email", true ], ["whatsapp", true]]
    );
    assert.equal(resend.received[0].body.subject, "SOHOFI BRICO — Votre commande WEB-261227-ABCDE est en route");
    assert.match(gateway.received[0].body.text, /expédiée/);
    assert.equal(gateway.received[0].body.to, "+212612345678");

    // Email-only order: no WhatsApp attempt.
    const emailOnly = await notifyOrderStatus(order({customer_phone: null}), "cancelled", env);
    assert.deepEqual(emailOnly.map((outcome) => outcome.channel), ["email"]);

    // Nothing configured: no attempts at all, and no error.
    assert.deepEqual(await notifyOrderStatus(order(), "confirmed", {}), []);

    // Pending has no announcement.
    assert.deepEqual(await notifyOrderStatus(order(), "pending", env), []);

    await resend.close();
    await gateway.close();
});

test("a failing channel is reported, not thrown, and carries the other channel's success", async () => {
    const resend = await stub(500);
    const gateway = await stub(200);
    const originalError = console.error;
    console.error = () => {};
    try {
        const env = {...ENV_RESEND, RESEND_API_BASE: resend.url, SHOP_WHATSAPP_WEBHOOK_URL: `${gateway.url}/send`};
        const outcomes = await notifyOrderStatus(order(), "confirmed", env);
        assert.deepEqual(
            outcomes.map((outcome) => [outcome.channel, outcome.ok, outcome.reason]),
            [[ "email", false, "http_500" ], ["whatsapp", true, undefined]]
        );
        // Unreachable gateway: network failure.
        const offline = await notifyOrderStatus(order({customer_email: null}), "confirmed", {...ENV_WHATSAPP, SHOP_WHATSAPP_WEBHOOK_URL: "http://127.0.0.1:1/send"});
        assert.deepEqual(offline, [{channel: "whatsapp", ok: false, to: "0612345678", reason: "network"}]);
    } finally {
        console.error = originalError;
        await resend.close();
        await gateway.close();
    }
});

test("audit notes describe each delivery outcome", () => {
    assert.equal(outcomeNote({channel: "email", ok: true, to: "sara@example.ma"}), "E-mail envoyé au client (sara@example.ma)");
    assert.equal(outcomeNote({channel: "whatsapp", ok: true, to: "0612345678"}), "WhatsApp envoyé au client (0612345678)");
    assert.equal(outcomeNote({channel: "whatsapp", ok: false, to: "0612345678", reason: "invalid_phone"}), "WhatsApp NON envoyé (numéro invalide)");
    assert.equal(outcomeNote({channel: "email", ok: false, to: "a@b.co", reason: "http_503"}), "E-mail NON envoyé (http_503)");
});
