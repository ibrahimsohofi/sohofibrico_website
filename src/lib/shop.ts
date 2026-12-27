import {
  readStoredValue,
  removeStoredValue,
  writeStoredValue,
} from "./shopBrowserState.mjs";

export type Product = {
  id: number;
  name: string;
  name_ar?: string;
  description?: string;
  description_ar?: string;
  category_id: number | null;
  price: number;
  stock: number;
  min_stock?: number;
  unit: string;
  image?: string;
  brand?: string;
  sku?: string;
  barcode?: string;
  sold?: number;
  featured?: boolean;
};
export type Category = {
  id: number;
  name: string;
  name_ar?: string;
  description?: string;
  description_ar?: string;
  count: number;
  color?: string;
};
export type CatalogSettings = {
  currency: string;
  delivery_fee: number;
  free_delivery_from: number;
  pickup_enabled: boolean;
  max_quantity_per_line: number;
  /** False when the API has no product photo folder: the SPA skips image requests entirely. */
  images_available?: boolean;
  /** Delivery estimate shown before checkout (fr); empty when the shop has not set one. */
  delivery_estimate?: string;
  /** Arabic delivery estimate; falls back to the French text. */
  delivery_estimate_ar?: string;
};
export type Catalog = {
  settings: CatalogSettings;
  categories: Category[];
  products: Product[];
};
export type CartLine = { product: Product; quantity: number };
export type Order = {
  order_number: string;
  status: string;
  created_at: string;
  delivery?: { method: string };
  subtotal: number;
  discount?: number;
  promo_code?: string | null;
  delivery_fee: number;
  total: number;
  items: {
    product_id: number;
    name: string;
    quantity: number;
    unit_price: number;
    line_total?: number;
  }[];
};
export type ServerQuote = {
  delivery_method: string;
  items: {
    product_id: number;
    product_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
  subtotal: number;
  delivery_fee: number;
  total: number;
};
/** Order as staff see it: every contact and fulfilment field, plus the audit trail. */
export type StaffOrderEvent = {
  id: number;
  type: "created" | "confirmed" | "shipped" | "delivered" | "cancelled" | "expired" | "note" | "notified";
  note: string | null;
  actor_id: number | null;
  actor_name: string | null;
  created_at: string;
};
export type StaffOrder = Order & {
  id: number;
  updated_at: string;
  reservation_expires_at: string | null;
  customer: { id: number | null; name: string; phone: string; email: string | null };
  delivery: { method: string; city: string | null; address: string | null };
  payment_method: string;
  language: string;
  notes: string | null;
  items_count: number;
};
export type StaffOrderDetail = StaffOrder & { items: Order["items"]; events: StaffOrderEvent[] };
/** Signed-in shopper returned by the account API (never includes credentials). */
export type Customer = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  /** True once the e-mail link (or phone code) has been confirmed: only then do guest orders attach. */
  email_verified?: boolean;
  phone_verified?: boolean;
  created_at?: string | null;
};
/** How a verification message actually left the API: a provider took it, or it only hit the log. */
export type VerifyDelivery = "email" | "whatsapp" | "console" | "failed";
export type VerificationOutcome = { email: VerifyDelivery | null; phone: VerifyDelivery | null };
export const isCustomer = (value: unknown): value is Customer => {
  const row = value as Customer | null;
  return Boolean(row) && typeof row === "object" && Number.isSafeInteger(row?.id) && typeof row?.name === "string" && typeof row?.email === "string";
};

export const API = (import.meta.env.VITE_SHOP_API_URL || "").replace(/\/$/, "");
export const WHATSAPP = import.meta.env.VITE_SHOP_WHATSAPP || "";
/** Live checkout and tracking need the storefront API; the static catalogue is browse-only. */
export const LIVE_ORDERING = Boolean(API);
const IMAGE_BASE = (import.meta.env.VITE_SHOP_IMAGE_BASE || API).replace(/\/$/, "");
// Uploads are not shipped with the static catalogue. Without an image origin
// (or an explicit "/" for same-origin uploads) skip the doomed requests and
// show the branded fallback tile straight away.
const EXPLICIT_IMAGE_BASE = Boolean(import.meta.env.VITE_SHOP_IMAGE_BASE);
let imagesEnabled = Boolean(import.meta.env.VITE_SHOP_IMAGE_BASE || API);
/**
 * The API reports whether its /uploads folder exists (catalogue settings `images_available`).
 * When it does not, stop requesting product photos and render the shelf-label tile at once,
 * instead of firing one 404 per product card. An explicit VITE_SHOP_IMAGE_BASE always wins.
 */
export const setImagesAvailable = (available: boolean) => {
  imagesEnabled = EXPLICIT_IMAGE_BASE || (Boolean(API) && available);
};
export const imageUrl = (image?: string) =>
  !image
    ? ""
    : /^https?:\/\//i.test(image)
      ? image
      : imagesEnabled
        ? `${IMAGE_BASE}/${image.replace(/^\/+/, "")}`
        : "";
export const money = (value: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 }).format(value);
export const integer = (value: number) =>
  new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 }).format(value);
export const round2 = (value: number) => Math.round(value * 100) / 100;
/** Long date + time in the shopper's language; empty string for invalid input. */
export const formatDate = (value: string, lang: "fr" | "ar") => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-MA", {
      dateStyle: "long",
      timeStyle: "short",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
};
/** Unique-enough key for checkout idempotency (no crypto.randomUUID dependency). */
export const makeKey = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
/** Copy to clipboard with a legacy fallback for iframes / insecure origins. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
/** Replace `{key}` placeholders in a translated string. */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/* ---------- browser storage (local first, session as fallback) ---------- */
const browserStorages = (): Storage[] => {
  if (typeof window === "undefined") return [];
  const stores: Storage[] = [];
  try {
    stores.push(window.localStorage);
  } catch {
    /* storage can be blocked by privacy settings */
  }
  try {
    stores.push(window.sessionStorage);
  } catch {
    /* try whichever store remains available */
  }
  return stores;
};
export const stored = (key: string) => readStoredValue(key, browserStorages());
export const store = (key: string, value: string) =>
  writeStoredValue(key, value, browserStorages());
export const unstore = (key: string) => removeStoredValue(key, browserStorages());
export function storedJson<T>(key: string, fallback: T, guard: (value: unknown) => value is T): T {
  try {
    const value: unknown = JSON.parse(stored(key) || "null");
    return guard(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
export const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => Number.isSafeInteger(item));

export const STORAGE_KEYS = {
  lang: "sohofi-lang",
  cart: "sohofi-cart",
  orders: "sohofi-shop-orders",
  attempt: "sohofi-checkout-attempt",
  viewed: "sohofi-recently-viewed",
  wishlist: "sohofi-wishlist",
  auth: "sohofi-auth-token",
  customer: "sohofi-auth-customer",
} as const;

/* ---------- search ---------- */
/**
 * Lowercase, strip Latin accents and Arabic diacritics/tatweel, unify alef/yeh/teh marbuta.
 * After NFD every accent / haraka is a separate combining mark (\p{M}); tatweel is U+0640.
 */
export const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}|\u0640/gu, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const tokenize = (value: string) => normalize(value).split(" ").filter(Boolean);

/* ---------- delivery ---------- */
/**
 * Free-delivery threshold the shop actually honours, or 0 for "never free".
 * Same rule as the API (`deliveryFeeFor` in backend/shop/catalogRules.js):
 * a threshold of 0 (or missing) means delivery is always charged, so copy such
 * as "Livraison offerte dès X DH" must not be rendered in that case.
 */
export const freeDeliveryFrom = (settings?: Pick<CatalogSettings, "free_delivery_from">) => {
  const from = Number(settings?.free_delivery_from || 0);
  return Number.isFinite(from) && from > 0 ? from : 0;
};

/* ---------- quantity rules ---------- */
export const lineLimit = (product: Product, settings?: CatalogSettings) =>
  Math.max(0, Math.min(product.stock, settings?.max_quantity_per_line || 200));
/** Few units left: at or below the shop's own reorder level, and never more than 5. */
export const isLowStock = (product: Product) =>
  product.stock > 0 && product.stock <= Math.max(1, Math.min(5, Math.max(product.min_stock || 0, 3)));

/* ---------- contact ---------- */
/** Same rule as the API: Moroccan number -> "0XXXXXXXXX" (05/06/07/08), else null. */
export const normalisePhone = (value: string) => {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00212")) digits = digits.slice(5);
  else if (digits.startsWith("212")) digits = digits.slice(3);
  if (digits.length === 9) digits = `0${digits}`;
  return /^0[5-8]\d{8}$/.test(digits) ? digits : null;
};
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export const whatsappUrl = (text: string) =>
  WHATSAPP ? `https://wa.me/${WHATSAPP.replace(/\D/g, "")}?text=${encodeURIComponent(text)}` : "";
/** Display reference shown on fallback tiles and in WhatsApp messages. */
export const reference = (id: number) => `SB-${String(id).padStart(4, "0")}`;

/* ---------- routing ---------- */
/** Information pages: one fixed French slug each, shared by both languages. */
export const PAGE_PATHS = {
  about: "/a-propos",
  contact: "/contact",
  faq: "/faq",
  legal: "/mentions-legales",
  terms: "/cgv",
  privacy: "/confidentialite",
  returns: "/retours-garantie",
} as const;
export type InfoView = keyof typeof PAGE_PATHS;
/** Customer account pages, also one fixed French slug each. */
export const AUTH_PATHS = {
  login: "/connexion",
  signup: "/inscription",
  forgot: "/mot-de-passe-oublie",
  reset: "/reinitialiser-mot-de-passe",
  verify: "/verification",
} as const;
export type AuthView = keyof typeof AUTH_PATHS;
/** Staff back office. Not linked from the shopper chrome; reached by its URL or a bookmark. */
export const STAFF_PATH = "/equipe";
export type View = "home" | "catalog" | "product" | "orders" | "staff" | AuthView | InfoView | "notFound";
const INFO_BY_PATH = new Map<string, InfoView>(
  Object.entries(PAGE_PATHS).map(([view, path]) => [path, view as InfoView]),
);
const AUTH_BY_PATH = new Map<string, AuthView>(
  Object.entries(AUTH_PATHS).map(([view, path]) => [path, view as AuthView]),
);
export const isInfoView = (view: View): view is InfoView => view in PAGE_PATHS;
export const isAuthView = (view: View): view is AuthView => view in AUTH_PATHS;
export const viewFromPath = (rawPath: string): View => {
  const path = rawPath.replace(/\/+$/, "").toLowerCase() || "/";
  if (path === "/" || path === "/index.html") return "home";
  if (path.startsWith("/produit/")) return "product";
  if (path === "/commandes" || path.startsWith("/commandes/")) return "orders";
  if (path === "/catalogue" || path.startsWith("/catalogue/")) return "catalog";
  if (path === STAFF_PATH) return "staff";
  return AUTH_BY_PATH.get(path) ?? INFO_BY_PATH.get(path) ?? "notFound";
};
export const ORDER_STEPS = ["pending", "confirmed", "shipped", "delivered"] as const;
export type OrderStatus = (typeof ORDER_STEPS)[number] | "cancelled";
export const productIdFromPath = (path: string) => {
  const id = Number(path.split("/").filter(Boolean).pop());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
