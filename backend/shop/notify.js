// Outgoing customer messages from the storefront API: e-mail (Resend) and WhatsApp (webhook).
//
// Channels are optional and configured by environment:
//   e-mail    RESEND_API_KEY + SHOP_EMAIL_FROM (falls back to SHOP_RESET_FROM);
//             RESEND_API_BASE overrides https://api.resend.com (tests / proxy)
//   WhatsApp  SHOP_WHATSAPP_WEBHOOK_URL: POSTed {kind, to, phone, text, ...}, so any gateway that
//             turns JSON into a WhatsApp message (Cloud API template, 360dialog, Twilio) fits
//   staff     SHOP_STAFF_ALERT_EMAIL (comma-separated inboxes) and SHOP_STAFF_ALERT_WHATSAPP
//             (comma-separated Moroccan numbers): where a new online order is announced. The
//             same alert is always written to the API log, so nothing is lost without providers.
//
// Nothing here throws for an unconfigured channel: callers get {ok:false, reason:"not_configured"}
// and decide what to tell staff. Network / provider failures are logged and reported, never thrown.
const {normalisePhone} = require("./phone");

const RESEND_DEFAULT_BASE = "https://api.resend.com";
const CURRENCY_LABEL = "DH";
const DEFAULT_NOTIFY_TIMEOUT_MS = 8000;

/** Abort a slow provider call so checkout never hangs on a stuck gateway. */
const providerSignal = (env = process.env) => {
    const ms = Number(env.SHOP_NOTIFY_TIMEOUT_MS) || DEFAULT_NOTIFY_TIMEOUT_MS;
    return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(Math.max(1000, Math.min(30000, ms)))
        : undefined;
};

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
            signal: providerSignal(env),
            body: JSON.stringify({from: emailFrom(env), to: [to], subject, text, html: html || text})
        });
        if (response.ok) return {ok: true};
        console.error(`E-mail provider answered ${response.status}`);
        return {ok: false, reason: `http_${response.status}`};
    } catch (error) {
        console.error("E-mail send failed:", error.message);
        return {ok: false, reason: error.name === "TimeoutError" ? "timeout" : "network"};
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
            signal: providerSignal(env),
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
        return {ok: false, reason: error.name === "TimeoutError" ? "timeout" : "network"};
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
            created: {
                subject: `سهوفي بريكو — تم استلام طلبك ${number}`,
                lines: [
                    `مرحباً ${name}،`,
                    `لقد استلمنا طلبك ${number} (${total}).`,
                    pickup ? "سيتصل بك فريقنا لتأكيده، ويمكنك استلامه من المتجر." : `سيتصل بك فريقنا لتأكيده وسيتم توصيله إلى: ${where}.`,
                    "يمكنك تتبع حالة الطلب في أي وقت من رابط التتبع أدناه."
                ]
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
        created: {
            subject: `SOHOFI BRICO — Nous avons bien reçu votre commande ${number}`,
            lines: [
                `Bonjour ${name},`,
                `Nous avons bien reçu votre commande ${number} (${total}).`,
                pickup
                    ? "Notre équipe vous contacte pour la confirmer ; vous pourrez la retirer en magasin."
                    : `Notre équipe vous contacte pour la confirmer. Livraison prévue à : ${where}.`,
                "Vous pouvez suivre son statut à tout moment depuis le lien ci-dessous."
            ]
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
    // Development fallback: without any provider the copy goes to the API log instead of
    // silently disappearing, so a local run shows exactly what the customer would receive.
    if (outcomes.length === 0) {
        console.log(`[message client non envoyé — aucun canal configuré] ${copy.subject}\n${copy.text}`);
    }
    return outcomes;
};

/** One-line audit note describing a delivery outcome (recorded as a `notified` order event). */
const outcomeNote = (outcome) => {
    const target = outcome.channel === "email" ? "E-mail" : "WhatsApp";
    const prefix = outcome.staff ? "Alerte équipe — " : "";
    if (outcome.ok) return `${prefix}${target} envoyé ${outcome.staff ? "à l'équipe" : "au client"} (${outcome.to})`;
    const reasons = {
        not_configured: "canal non configuré",
        invalid_phone: "numéro invalide",
        network: "réseau indisponible",
        timeout: "délai dépassé"
    };
    return `${prefix}${target} NON envoyé (${reasons[outcome.reason] || outcome.reason || "erreur"})`;
};

/* ---------------- staff alerts ---------------- */

const listEnv = (value) =>
    String(value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

/** Inboxes told about every new online order (SHOP_STAFF_ALERT_EMAIL, comma-separated). */
const staffAlertEmails = (env = process.env) => listEnv(env.SHOP_STAFF_ALERT_EMAIL);
/** Moroccan phone numbers alerted on WhatsApp (SHOP_STAFF_ALERT_WHATSAPP, comma-separated). */
const staffAlertPhones = (env = process.env) => listEnv(env.SHOP_STAFF_ALERT_WHATSAPP);

/** New-order alert copy for the shop team (internal, French) plus a compact WhatsApp version. */
const newOrderAlertCopy = (order, env = process.env) => {
    const origin = String(env.SHOP_STOREFRONT_URL || "http://localhost:5176").replace(/\/+$/, "");
    const boardUrl = `${origin}/equipe`;
    const pickup = order.delivery_method === "pickup" || order.delivery?.method === "pickup";
    const where = pickup ? "Retrait en magasin" : [order.address, order.delivery?.address, order.city, order.delivery?.city]
        .filter(Boolean)
        .filter((part, index, list) => list.indexOf(part) === index)
        .join(", ") || "Livraison à confirmer";
    const number = order.order_number;
    const total = money(order.total);
    const items = Array.isArray(order.items) ? order.items : [];
    const contact = [order.customer_phone, order.customer_email].filter(Boolean).join(" · ");
    const lines = [
        `Nouvelle commande en ligne ${number} — ${total}`,
        `Client : ${order.customer_name || "—"}${contact ? ` (${contact})` : ""}`,
        `${pickup ? "Retrait" : "Livraison"} : ${where}`,
        ...(items.length ? ["", "Articles :", ...items.map((item) => `- ${item.quantity} × ${item.name}`)] : []),
        ...(order.notes ? ["", `Note du client : ${order.notes}`] : []),
        "",
        `À traiter dans le back office : ${boardUrl}`,
        "Confirmez la commande pour bloquer le stock ; une commande non confirmée libère ses unités après expiration de la réservation."
    ];
    const text = lines.join("\n");
    const whatsappText = [
        `Nouvelle commande ${number} — ${total}`,
        `${order.customer_name || "Client"} · ${order.customer_phone || ""}`.trim(),
        where
    ].join("\n");
    return {
        subject: `Nouvelle commande ${number} — ${total}`,
        text,
        html: htmlShell(lines, boardUrl),
        whatsappText,
        logLine: `[nouvelle commande] ${number} · ${total} · ${order.customer_name || "—"} · ${where}`
    };
};

/**
 * Announce a new online order to the shop team: e-mail inboxes, WhatsApp numbers and always the
 * API log. Never throws; returns every configured-channel outcome so it can be audited.
 * @returns {Promise<Array<{channel:"email"|"whatsapp", ok:boolean, to:string, reason?:string, staff:true}>>}
 */
const notifyNewOrder = async (order, env = process.env) => {
    const copy = newOrderAlertCopy(order, env);
    console.log(copy.logLine);
    const outcomes = [];
    if (emailConfigured(env)) {
        for (const to of staffAlertEmails(env)) {
            const result = await sendEmail({to, subject: copy.subject, text: copy.text, html: copy.html}, env);
            outcomes.push({channel: "email", ok: result.ok, to, reason: result.reason, staff: true});
        }
    }
    if (whatsappConfigured(env)) {
        for (const to of staffAlertPhones(env)) {
            const result = await sendWhatsapp(
                {
                    to,
                    text: copy.whatsappText,
                    kind: "staff_alert",
                    data: {order_number: order.order_number, status: order.status || "pending", staff: true}
                },
                env
            );
            outcomes.push({channel: "whatsapp", ok: result.ok, to, reason: result.reason, staff: true});
        }
    }
    return outcomes;
};

/* ---------------- back in stock ---------------- */

const productUrl = (product, env = process.env) => {
    const origin = String(env.SHOP_STOREFRONT_URL || "http://localhost:5176").replace(/\/+$/, "");
    return `${origin}/produit/${product.id}`;
};

/** "De nouveau disponible" copy in the language the alert was left in. */
const stockAlertCopy = (product, language = "fr", env = process.env) => {
    const lang = language === "ar" ? "ar" : "fr";
    const name = product.name_ar && lang === "ar" ? product.name_ar : product.name;
    const url = productUrl(product, env);
    const price = money(product.price);
    if (lang === "ar") {
        const lines = [
            "مرحباً،",
            `المنتج « ${name} » (${price}) متوفر من جديد في سهوفي بريكو.`,
            "الكميات محدودة: يمكنك الطلب الآن عبر رابط المنتج أدناه."
        ];
        return {
            subject: `سهوفي بريكو — عودة المنتج ${name} إلى المخزون`,
            text: [...lines, "", `${url}`, "سهوفي بريكو — مواد البناء والأدوات"].join("\n"),
            html: htmlShell(lines, url),
            lang
        };
    }
    const lines = [
        "Bonjour,",
        `Le produit « ${name} » (${price}) est de nouveau disponible chez SOHOFI BRICO.`,
        "Les quantités sont limitées : vous pouvez commander dès maintenant depuis la fiche produit ci-dessous."
    ];
    return {
        subject: `SOHOFI BRICO — ${name} est de retour en stock`,
        text: [...lines, "", `Voir le produit : ${url}`, "SOHOFI BRICO — Matériaux, outillage et fournitures"].join("\n"),
        html: htmlShell(lines, url),
        lang
    };
};

/**
 * Tell one shopper their watched product is back. Same channels as everything else; never throws.
 * @returns {Promise<Array<{channel:"email"|"whatsapp", ok:boolean, to:string, reason?:string}>>}
 */
const notifyStockAlert = async (alert, product, env = process.env) => {
    const copy = stockAlertCopy(product, alert.language, env);
    const outcomes = [];
    if (alert.email && emailConfigured(env)) {
        const result = await sendEmail({to: alert.email, subject: copy.subject, text: copy.text, html: copy.html}, env);
        outcomes.push({channel: "email", ok: result.ok, to: alert.email, reason: result.reason});
    }
    if (alert.phone && whatsappConfigured(env)) {
        const result = await sendWhatsapp(
            {to: alert.phone, text: copy.text, kind: "stock_alert", data: {product_id: product.id, language: copy.lang}},
            env
        );
        outcomes.push({channel: "whatsapp", ok: result.ok, to: alert.phone, reason: result.reason});
    }
    if (outcomes.length === 0) {
        console.log(`[alerte stock non envoyée — aucun canal configuré] ${copy.subject}\n${copy.text}`);
    }
    return outcomes;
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
    staffAlertEmails,
    staffAlertPhones,
    newOrderAlertCopy,
    notifyNewOrder,
    stockAlertCopy,
    notifyStockAlert,
    outcomeNote,
    escapeHtml,
    htmlShell
};
