// Online shop (storefront/) catalogue rules, shared by:
//   - storefront/backend/shop/shopRoutes.js  (live API: GET /api/shop/catalog)
//   - storefront/scripts/build-catalog.mjs          (static snapshot: storefront/public/catalog.json)
// Both outputs use the SAME shape, so the storefront reads either one without changes.
//
// Rules
//   - Only active products with a real selling price are published. A price of 0, or 1 MAD with a
//     purchase price of 0 / 1 MAD, is the "not entered yet" value of the catalogue import: hidden.
//   - Placeholder images from the Odoo import ("placeholder_thumbnail...") count as "no image".
//   - Image paths are stored without a leading slash ("uploads/..."): the storefront prefixes them
//     with the API origin (live) or VITE_SHOP_IMAGE_BASE (static snapshot).
//   - Purchase prices, suppliers and shelf locations are internal: never sent to the shop.

const CATALOG_VERSION = 1;

const toNumber = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

const round2 = (value) => Math.round(toNumber(value) * 100) / 100;

const cleanText = (value) => {
    if (value === null || value === undefined) return undefined;
    const text = String(value).trim();
    return text ? text : undefined;
};

/** Selling price is real (not the 0 / 1 MAD "to fill in" value). */
const isSellable = (row) => {
    if (row.is_active === 0 || row.is_active === false || row.is_active === "0") return false;
    const price = toNumber(row.selling_price);
    const purchase = toNumber(row.purchase_price);
    if (price <= 0) return false;
    if (price <= 1 && purchase <= 1) return false;
    return true;
};

/** "uploads/x.png" | "/uploads/x.png" -> "uploads/x.png"; placeholders and empty -> undefined. */
const normaliseImage = (imageUrl) => {
    const raw = cleanText(imageUrl);
    if (!raw) return undefined;
    if (/placeholder/i.test(raw)) return undefined;
    if (/^https?:\/\//i.test(raw)) return raw;
    return raw.replace(/^\/+/, "");
};

/** Products-table row (+ optional `sold` total) -> public shop product. Undefined fields are dropped by JSON. */
const toShopProduct = (row, sold = 0) => ({
    id: toNumber(row.id),
    name: cleanText(row.name_fr) || cleanText(row.name) || `#${row.id}`,
    name_ar: cleanText(row.name_ar),
    description: cleanText(row.description_fr) || cleanText(row.description),
    description_ar: cleanText(row.description_ar),
    category_id: row.category_id === null || row.category_id === undefined ? null : toNumber(row.category_id),
    price: round2(row.selling_price),
    stock: Math.max(0, Math.trunc(toNumber(row.remaining_stock))),
    min_stock: Math.max(0, Math.trunc(toNumber(row.min_stock_level))),
    unit: cleanText(row.unit) || "piece",
    image: normaliseImage(row.image_url),
    brand: cleanText(row.brand),
    sku: cleanText(row.sku),
    barcode: cleanText(row.barcode),
    weight: row.weight === null || row.weight === undefined ? undefined : toNumber(row.weight) || undefined,
    dimensions: cleanText(row.dimensions),
    warranty_months: toNumber(row.warranty_months) || undefined,
    featured: row.is_featured ? true : undefined,
    sold: sold > 0 ? Math.trunc(sold) : undefined,
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : undefined
});

const toShopCategory = (row, count) => ({
    id: toNumber(row.id),
    name: cleanText(row.name_fr) || cleanText(row.name) || `#${row.id}`,
    name_ar: cleanText(row.name_ar),
    description: cleanText(row.description_fr) || cleanText(row.description),
    description_ar: cleanText(row.description_ar),
    color: cleanText(row.color),
    count
});

/** Delivery settings shared by the catalogue and the order API (env overrides, MAD). */
const shopSettings = (env = process.env) => ({
    currency: "MAD",
    delivery_fee: round2(env.SHOP_DELIVERY_FEE ?? 30),
    free_delivery_from: round2(env.SHOP_FREE_DELIVERY_FROM ?? 500),
    pickup_enabled: env.SHOP_PICKUP_ENABLED !== "0",
    max_quantity_per_line: Math.max(1, Math.trunc(toNumber(env.SHOP_MAX_QTY_PER_LINE, 200))),
    reservation_minutes: Math.min(120, Math.max(1, Math.trunc(toNumber(env.SHOP_RESERVATION_MINUTES, 15)))),
    // Whether /uploads can actually be served (the API sets SHOP_IMAGES_AVAILABLE from its uploads
    // folder, or the storefront sets VITE_SHOP_IMAGE_BASE). The SPA skips the product photos when
    // false, so it renders the shelf-label tile without firing hundreds of doomed image requests.
    images_available: String(env.SHOP_IMAGES_AVAILABLE ?? "1") !== "0",
    // Delivery estimate shown before checkout (cart + checkout summary). Empty -> the storefront's
    // own localized default.
    delivery_estimate: String(env.SHOP_DELIVERY_ESTIMATE ?? "").trim(),
    delivery_estimate_ar: String(env.SHOP_DELIVERY_ESTIMATE_AR ?? "").trim()
});

/** Delivery fee for a subtotal: free from `free_delivery_from` (0 = never free) and for pickup. */
const deliveryFeeFor = (subtotal, method, settings) => {
    if (method === "pickup") return 0;
    if (settings.free_delivery_from > 0 && subtotal >= settings.free_delivery_from) return 0;
    return settings.delivery_fee;
};

/**
 * Builds the catalogue document from raw rows.
 * @param {{products: object[], categories: object[], soldByProduct?: Map<number, number>, source: string, env?: object}} input
 */
const buildCatalog = ({products, categories, soldByProduct = new Map(), source, env}) => {
    const shopProducts = products
        .filter(isSellable)
        .map((row) => toShopProduct(row, soldByProduct.get(toNumber(row.id)) || 0));
    const counts = new Map();
    for (const p of shopProducts) {
        if (p.category_id !== null) counts.set(p.category_id, (counts.get(p.category_id) || 0) + 1);
    }
    const shopCategories = categories
        .map((row) => toShopCategory(row, counts.get(toNumber(row.id)) || 0))
        .filter((c) => c.count > 0)
        .sort((a, b) => b.count - a.count);
    return {
        version: CATALOG_VERSION,
        generated_at: new Date().toISOString(),
        source,
        settings: shopSettings(env),
        categories: shopCategories,
        products: shopProducts
    };
};

module.exports = {
    CATALOG_VERSION,
    round2,
    isSellable,
    normaliseImage,
    toShopProduct,
    toShopCategory,
    shopSettings,
    deliveryFeeFor,
    buildCatalog
};
