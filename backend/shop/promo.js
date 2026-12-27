// Promo codes: validation rules and discount arithmetic, shared by the validate endpoint,
// order creation and the CLI (`scripts/promo.js`).
//
// A promo row (table `shop_promos`, migration 0004) is:
//   code         uppercase, 3–40 chars of A-Z, 0-9, "_" or "-"
//   kind         "percent" (value = 1..100) or "fixed" (value = MAD off the subtotal)
//   value        the percentage or the fixed amount
//   min_subtotal smallest subtotal the code applies to (0 / NULL = no minimum)
//   max_uses     total redemptions allowed (NULL = unlimited)
//   starts_at / ends_at  optional UTC window
//   is_active    0 disables the code without deleting its history
const PROMO_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;
const PROMO_KINDS = ["percent", "fixed"];
const MAX_VALUE = 1000000;

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** " bienvenue10 " -> "BIENVENUE10"; "" when the shape is not a valid code. */
const normalisePromoCode = (value) => {
    const code = String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
    return PROMO_CODE_PATTERN.test(code) ? code : "";
};

/** Percent promo: whole number 1..100. Fixed promo: amount in MAD (0 < value <= 1 000 000). */
const normalisePromoValue = (kind, rawValue) => {
    const value = round2(rawValue);
    if (!PROMO_KINDS.includes(kind)) return {error: "Type de code invalide (percent ou fixed)"};
    if (!Number.isFinite(value) || value <= 0 || value > MAX_VALUE) return {error: "Valeur du code invalide"};
    if (kind === "percent" && value > 100) return {error: "Un pourcentage ne peut pas dépasser 100"};
    return {value};
};

const asUtcIso = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    const text = String(value).trim();
    return /Z$|[+-]\d\d:\d\d$/.test(text) ? new Date(text).toISOString() : `${text.replace(" ", "T")}Z`;
};

/** Database row -> plain promo object (dates as UTC ISO strings). */
const promoFromRow = (row) => ({
    id: Number(row.id),
    code: String(row.code),
    kind: row.kind === "fixed" ? "fixed" : "percent",
    value: Number(row.value),
    min_subtotal: Number(row.min_subtotal) || 0,
    max_uses: row.max_uses === null || row.max_uses === undefined ? null : Number(row.max_uses),
    used_count: Number(row.used_count) || 0,
    starts_at: asUtcIso(row.starts_at),
    ends_at: asUtcIso(row.ends_at),
    is_active: Number(row.is_active) === 1
});

/**
 * Whether `promo` may be used for `subtotal` at `now`.
 * @returns {{ok: true} | {ok: false, code: string, error: string, min_subtotal?: number}}
 */
const promoStatus = (promo, subtotal, now = new Date()) => {
    if (!promo || !promo.is_active) {
        return {ok: false, code: "PROMO_INVALID", error: "Ce code promo n'est pas valide"};
    }
    const at = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (promo.starts_at && new Date(promo.starts_at).getTime() > at) {
        return {ok: false, code: "PROMO_INVALID", error: "Ce code promo n'est pas encore actif"};
    }
    if (promo.ends_at && new Date(promo.ends_at).getTime() < at) {
        return {ok: false, code: "PROMO_EXPIRED", error: "Ce code promo a expiré"};
    }
    if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
        return {ok: false, code: "PROMO_USED_UP", error: "Ce code promo a atteint sa limite d'utilisation"};
    }
    const min = Number(promo.min_subtotal) || 0;
    if (min > 0 && round2(subtotal) < min) {
        return {
            ok: false,
            code: "PROMO_MIN_SUBTOTAL",
            error: `Ce code s'applique à partir de ${min} MAD d'achat`,
            min_subtotal: min
        };
    }
    return {ok: true};
};

/** Discount in MAD for a subtotal, never more than the subtotal itself. */
const promoDiscount = (promo, subtotal) => {
    const base = Math.max(0, round2(subtotal));
    if (!promo || base === 0) return 0;
    const raw = promo.kind === "fixed" ? Number(promo.value) || 0 : (base * (Number(promo.value) || 0)) / 100;
    return Math.min(base, round2(raw));
};

module.exports = {
    PROMO_CODE_PATTERN,
    PROMO_KINDS,
    normalisePromoCode,
    normalisePromoValue,
    promoFromRow,
    promoStatus,
    promoDiscount
};
