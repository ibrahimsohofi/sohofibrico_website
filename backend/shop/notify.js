// Outgoing customer messages from the storefront API: e-mail (Resend) and WhatsApp (webhook).
//
// Channels are optional and configured by environment:
//   e-mail    RESEND_API_KEY + SHOP_EMAIL_FROM (falls back to SHOP_RESET_FROM);
//             RESEND_API_BASE overrides https://api.resend.com (tests / proxy)
//   WhatsApp  SHOP_WHATSAPP_WEBHOOK_URL: POSTed {kind, to, phone, text, ...}, so any gateway that
//             turns JSON into a WhatsApp message (Cloud API template, 360dialog, Twilio) fits
//
// Nothing here throws for an unconfigured channel: callers get {ok:false, reason:"not_configured"}
// and decide what to tell staff. Network / provider failures are logged and reported, never thrown.
const {normalisePhone} = require("./shopRoutes");

const RESEND_DEFAULT_BASE = "https://api.resend.com";
const CURRENCY_LABEL = "DH";

const emailFrom = (env = process.env) => String(env.SHOP_EMAIL_FROM || env.SHOP_RESET_FROM || "").trim();

/** True when the API can send e-mail itself through Resend. */
const emailConfigured = (env = process.env) => Boolean(String(env.RESEND_API_KEY || "").trim() && emailFrom(env));

/** The WhatsApp gateway URL, or "" when not configured. */
const whatsappWebhook = (env = process.env) => String(env.SHOP_WHATSAPP_WEBHOOK_URL || "").trim();
const whatsappConfigured = (env = process.env) => Boolean(whatsappWebhook(env));

/** "06 12 34 56 78" / "+212 612…" -> "+212612345678"; null when it is not a Moroccan number. */
const toE164 = (value) => {
    const local = normalisePhone(value);
    return local ? `+212${local.slice(1)}` : null;
};

/**
 * Send one e-mail through Resend.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
const sendEmail = async ({to, subject, text, html}, env = process.env) => {
    if (!emailConfigured(env)) return {ok: false, reason: "not_configured"};
    const base = String(env.RESEND_API_BASE || RESEND_DEFAULT_BASE).replace(/\/+$/, "");
    try {
        const response = await fetch(`${base}/emails`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`
            },
            body: JSON.stringify({from: emailFrom(env), to: [to], subject, text, html: html || text})
        });
        if (response.ok) return {ok: true};
        console.error(`E-mail provider answered ${response.status}`);
        return {ok: false, reason: `http_${response.status}`};
    } catch (error) {
        console.error("E-mail send failed:", error.message);
        return {ok: false, reason: "network"};
    }
};

/**
 * Send one WhatsApp message through the configured gateway.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
const sendWhatsapp = async ({to, text, kind, data = {}}, env = process.env) => {
    const webhook = whatsappWebhook(env);
    if (!webhook) return {ok: false, reason: "not_configured"};
    const e164 = toE164(to);
    if (!e164) return {ok: false, reason: "invalid_phone"};
    try {
        const response = await fetch(webhook, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                kind,
                to: e164,
                phone: normalisePhone(to),
                text,
                site: "SOHOFIBRICO",
                ...data
            })
        });
        if (response.ok) return {ok: true};
        console.error(`WhatsApp gateway answered ${response.status}`);
        return {ok: false, reason: `http_${response.status}`};
    } catch (error) {
        console.error("WhatsApp gateway failed:", error.message);
        return {ok: false, reason: "network"};
    }
};

/* ---------------- copy ---------------- */

const escapeHtml = (value) =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const htmlShell = (paragraphs, link) =>
    [
        '<div style="font-family:Arial,Helvetica,sans-serif;color:#0B2340;line-height:1.5">',
        ...paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`),
        link
            ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#F76B03;color:#0B2340;font-weight:700;text-decoration:none;border-radius:4px">Suivre ma commande</a></p>`
            : "",
        '<p style="font-size:13px;color:#5c6774">SOHOFI BRICO — Matériaux, outillage et fournitures</p>',
        "</div>"
    ].join("");

const money = (value) => `${Number(value || 0).toFixed(2).replace(/\.00$/, "")} ${CURRENCY_LABEL}`;

/** Order-status copy in the language the order was placed in. */
const orderStatusCopy = (order, status, env = process.env) => {
    const lang = order.language === "ar" ? "ar" : "fr";
    const origin = String(env.SHOP_STOREFRONT_URL || "http://localhost:5176").replace(/\/+$/, "");
    const trackUrl = `${origin}/commandes`;
    const number = order.order_number;
    const total = money(order.total);
    const pickup = order.delivery_method === "pickup";
    const where = pickup ? "" : [order.address, order.city].filter(Boolean).join(", ");
    const name = order.customer_name || "";

    if (lang === "ar") {
        const ar = {
            confirmed: {
                subject: `سهوفي بريكو — تم تأكيد طلبك ${number}`,
                lines: [
                    `مرحباً ${name}،`,
                    `تم تأكيد طلبك ${number} (${total}) وهو قيد التحضير.`,
                    pickup ? "يمكنك استلامه من المتجر." : `سيتم توصيله إلى: ${where}.`
                ]
            },
            shipped: {
                subject: `سهوفي بريكو — طلبك ${number} في الطريق`,
                lines: [
                    `مرحباً ${name}،`,
                    `تم إرسال طلبك ${number} (${total}) وهو في طريقه إليك.`,
                    where ? `عنوان التوصيل: ${where}.` : "يمكنك استلامه من المتجر."
                ]
            },
            delivered: {
                subject: `سهوفي بريكو — تم تسليم طلبك ${number}`,
                lines: [`مرحباً ${name}،`, `تم تسليم طلبك ${number} (${total}).`, "شكراً لثقتك."]
            },
            cancelled: {
                subject: `سهوفي بريكو — تم إلغاء طلبك ${number}`,
                lines: [
                    `مرحباً ${name}،`,
                    `تم إلغاء طلبك ${number} (${total}).`,
                    "إذا كان لديك أي سؤال، تواصل معنا وسنكون سعداء بمساعدتك."
                ]
            }
        }[status];
        if (!ar) return null;
        const text = [...ar.lines, "", `تتبع الطلب: ${trackUrl}`, "سهوفي بريكو — مواد البناء والأدوات"].join("\n");
        return {subject: ar.subject, text, html: htmlShell(ar.lines, trackUrl), lang};
    }

    const fr = {
        confirmed: {
            subject: `SOHOFI BRICO — Votre commande ${number} est confirmée`,
            lines: [
                `Bonjour ${name},`,
                `Votre commande ${number} (${total}) est confirmée et en cours de préparation.`,
                pickup ? "Vous pouvez la retirer en magasin." : `Elle vous sera livrée à : ${where}.`
            ]
        },
        shipped: {
            subject: `SOHOFI BRICO — Votre commande ${number} est en route`,
            lines: [
                `Bonjour ${name},`,
                `Votre commande ${number} (${total}) vient d’être expédiée.`,
                where ? `Adresse de livraison : ${where}.` : "Vous pouvez la retirer en magasin."
            ]
        },
        delivered: {
            subject: `SOHOFI BRICO — Votre commande ${number} est livrée`,
            lines: [`Bonjour ${name},`, `Votre commande ${number} (${total}) a bien été livrée.`, "Merci pour votre confiance."]
        },
        cancelled: {
            subject: `SOHOFI BRICO — Votre commande ${number} a été annulée`,
            lines: [
                `Bonjour ${name},`,
                `Votre commande ${number} (${total}) a été annulée.`,
                "Si vous avez la moindre question, répondez à cet e-mail ou contactez-nous."
            ]
        }
    }[status];
    if (!fr) return null;
    const text = [...fr.lines, "", `Suivre la commande : ${trackUrl}`, "SOHOFI BRICO — Matériaux, outillage et fournitures"].join("\n");
    return {subject: fr.subject, text, html: htmlShell(fr.lines, trackUrl), lang};
};

/**
 * Tell the customer about a status change, on every channel that is both configured and
 * reachable for this order (e-mail on file, phone on file). Never throws.
 * @returns {Promise<Array<{channel:"email"|"whatsapp", ok:boolean, to:string, reason?:string}>>}
 */
const notifyOrderStatus = async (order, status, env = process.env) => {
    const copy = orderStatusCopy(order, status, env);
    if (!copy) return [];
    const outcomes = [];
    if (order.customer_email && emailConfigured(env)) {
        const result = await sendEmail({to: order.customer_email, subject: copy.subject, text: copy.text, html: copy.html}, env);
        outcomes.push({channel: "email", ok: result.ok, to: order.customer_email, reason: result.reason});
    }
    if (order.customer_phone && whatsappConfigured(env)) {
        const result = await sendWhatsapp(
            {to: order.customer_phone, text: copy.text, kind: "order_status", data: {order_number: order.order_number, status, language: copy.lang}},
            env
        );
        outcomes.push({channel: "whatsapp", ok: result.ok, to: order.customer_phone, reason: result.reason});
    }
    return outcomes;
};

/** One-line audit note describing a delivery outcome (recorded as a `notified` order event). */
const outcomeNote = (outcome) => {
    const target = outcome.channel === "email" ? "E-mail" : "WhatsApp";
    if (outcome.ok) return `${target} envoyé au client (${outcome.to})`;
    const reasons = {
        not_configured: "canal non configuré",
        invalid_phone: "numéro invalide",
        network: "réseau indisponible"
    };
    return `${target} NON envoyé (${reasons[outcome.reason] || outcome.reason || "erreur"})`;
};

module.exports = {
    RESEND_DEFAULT_BASE,
    emailFrom,
    emailConfigured,
    whatsappWebhook,
    whatsappConfigured,
    toE164,
    sendEmail,
    sendWhatsapp,
    orderStatusCopy,
    notifyOrderStatus,
    outcomeNote,
    escapeHtml,
    htmlShell
};
