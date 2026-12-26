import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Dict, type Lang, dictionaries } from "./i18n";
import { buildSearchIndex } from "./search";
import {
  API,
  type CartLine,
  type Catalog,
  type Category,
  type Order,
  PAGE_PATHS,
  type Product,
  STORAGE_KEYS,
  type View,
  fill,
  isInfoView,
  isNumberArray,
  isStringArray,
  lineLimit,
  productIdFromPath,
  round2,
  store,
  stored,
  storedJson,
  viewFromPath,
} from "./shop";
import { reconcileCart } from "./shopBrowserState.mjs";

/* ---------------- catalogue filters <-> URL ---------------- */
export type Sort = "relevance" | "best" | "price-asc" | "price-desc" | "name";
export const SORTS: Sort[] = ["relevance", "best", "price-asc", "price-desc", "name"];
export type Filters = {
  query: string;
  category: string;
  maxPrice: number | null;
  inStock: boolean;
  sort: Sort;
};
export const EMPTY_FILTERS: Filters = {
  query: "",
  category: "all",
  maxPrice: null,
  inStock: false,
  sort: "relevance",
};
export const filtersFromSearch = (search: string): Filters => {
  const params = new URLSearchParams(search);
  const max = Number(params.get("max"));
  const sort = params.get("sort") as Sort;
  return {
    query: params.get("q") || "",
    category: params.get("category") || "all",
    maxPrice: Number.isFinite(max) && max > 0 ? max : null,
    inStock: params.get("stock") === "1",
    sort: SORTS.includes(sort) ? sort : "relevance",
  };
};
export const filtersToSearch = (f: Filters) => {
  const params = new URLSearchParams();
  if (f.query.trim()) params.set("q", f.query.trim());
  if (f.category !== "all") params.set("category", f.category);
  if (f.maxPrice !== null) params.set("max", String(f.maxPrice));
  if (f.inStock) params.set("stock", "1");
  if (f.sort !== "relevance") params.set("sort", f.sort);
  const text = params.toString();
  return text ? `?${text}` : "";
};

/* ---------------- pure display helpers ---------------- */
export const nameIn = (p: Product, lang: Lang) => (lang === "ar" && p.name_ar ? p.name_ar : p.name);
export const categoryIn = (c: Category, lang: Lang) => (lang === "ar" && c.name_ar ? c.name_ar : c.name);

export type Toast = {
  id: number;
  tone: "ok" | "warn";
  title: string;
  text?: string;
  action?: { label: string; run: () => void };
};
export type CheckoutSession = { id: number; reviewRequired: boolean; error: string };

const isCart = (value: unknown): value is CartLine[] =>
  Array.isArray(value) &&
  value.every(
    (line) =>
      line &&
      typeof line === "object" &&
      Number.isSafeInteger((line as CartLine).quantity) &&
      typeof (line as CartLine).product?.id === "number",
  );

function useShopState() {
  /* language */
  const [lang, setLang] = useState<Lang>(() => (stored(STORAGE_KEYS.lang) === "ar" ? "ar" : "fr"));
  const t: Dict = dictionaries[lang];
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    store(STORAGE_KEYS.lang, lang);
  }, [lang]);

  /* catalogue */
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const fetchCatalog = useCallback(async (requireLive = false): Promise<Catalog> => {
    if (requireLive && !API) throw new Error("Live catalogue is required for checkout");
    const res = await fetch(
      API ? `${API}/api/shop/catalog${requireLive ? "?fresh=1" : ""}` : "/catalog.json",
      requireLive ? { cache: "no-store" } : undefined,
    );
    if (!res.ok) throw new Error("Catalogue request failed");
    const body = await res.json();
    const next = body.catalog || body;
    if (!Array.isArray(next.products) || !next.settings) throw new Error("Invalid catalogue response");
    return next as Catalog;
  }, []);
  const retryCatalog = useCallback(async () => {
    setLoading(true);
    setCatalogError(false);
    try {
      setCatalog(await fetchCatalog());
    } catch {
      setCatalogError(true);
    } finally {
      setLoading(false);
    }
  }, [fetchCatalog]);
  useEffect(() => {
    let alive = true;
    fetchCatalog()
      .then((next) => alive && setCatalog(next))
      .catch(() => alive && setCatalogError(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchCatalog]);
  const products = catalog?.products || [];
  const categories = catalog?.categories || [];
  const settings = catalog?.settings;

  /* routing */
  const [view, setView] = useState<View>(() => viewFromPath(location.pathname));
  const [productId, setProductId] = useState<number | null>(() =>
    viewFromPath(location.pathname) === "product" ? productIdFromPath(location.pathname) : null,
  );
  const [filters, setFiltersState] = useState<Filters>(() =>
    viewFromPath(location.pathname) === "catalog" ? filtersFromSearch(location.search) : EMPTY_FILTERS,
  );
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const [successOrder, setSuccessOrder] = useState<Order | null>(null);

  const nav = useCallback((next: View, id?: number) => {
    const url =
      next === "product" && id
        ? `/produit/${id}`
        : next === "catalog"
          ? `/catalogue${filtersToSearch(filtersRef.current)}`
          : next === "orders"
            ? "/commandes"
            : isInfoView(next)
              ? PAGE_PATHS[next]
              : next === "notFound"
                ? `${location.pathname}${location.search}`
                : "/";
    if (`${location.pathname}${location.search}` !== url) history.pushState({}, "", url);
    setView(next);
    setProductId(next === "product" ? (id ?? null) : null);
    setSuccessOrder(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  useEffect(() => {
    const pop = () => {
      const next = viewFromPath(location.pathname);
      setView(next);
      setProductId(next === "product" ? productIdFromPath(location.pathname) : null);
      if (next === "catalog") setFiltersState(filtersFromSearch(location.search));
      setSuccessOrder(null);
    };
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    if (view !== "catalog") return;
    const url = `/catalogue${filtersToSearch(filters)}`;
    if (`${location.pathname}${location.search}` !== url) history.replaceState({}, "", url);
  }, [view, filters]);
  const setFilters = useCallback(
    (patch: Partial<Filters>) => setFiltersState((old) => ({ ...old, ...patch })),
    [],
  );
  const resetFilters = useCallback(
    () => setFiltersState((old) => ({ ...EMPTY_FILTERS, sort: old.sort })),
    [],
  );
  /** Open the catalogue with a fresh set of filters (e.g. one category or a search). */
  const goCatalog = useCallback(
    (patch: Partial<Filters> = {}) => {
      const next = { ...EMPTY_FILTERS, ...patch };
      filtersRef.current = next;
      setFiltersState(next);
      nav("catalog");
    },
    [nav],
  );

  /* search + merchandising (built once per catalogue) */
  const searchIndex = useMemo(() => buildSearchIndex(products, categories), [products, categories]);
  const bestSellers = useMemo(
    () =>
      [...products]
        .filter((p) => p.stock > 0)
        .sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || (b.sold || 0) - (a.sold || 0))
        .slice(0, 12),
    [products],
  );

  /* toasts */
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((old) => old.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = ++toastId.current;
      setToasts((old) => [...old.slice(-2), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), 3800);
    },
    [dismiss],
  );

  /* cart */
  const [cart, setCart] = useState<CartLine[]>(() => storedJson(STORAGE_KEYS.cart, [], isCart));
  const [cartOpen, setCartOpen] = useState(false);
  useEffect(() => {
    store(STORAGE_KEYS.cart, JSON.stringify(cart));
  }, [cart]);
  // Refresh stored lines with the latest catalogue data (price, stock, limits).
  useEffect(() => {
    if (!catalog) return;
    const byId = new Map(catalog.products.map((p) => [p.id, p]));
    setCart((old) => {
      let changed = false;
      const next = old.flatMap((line) => {
        const fresh = byId.get(line.product.id);
        if (!fresh) return [line];
        const quantity = Math.min(line.quantity, lineLimit(fresh, catalog.settings));
        if (fresh !== line.product || quantity !== line.quantity) changed = true;
        return quantity > 0 ? [{ product: fresh, quantity }] : [];
      });
      return changed ? next : old;
    });
  }, [catalog]);
  const quantityOf = (id: number) => cart.find((line) => line.product.id === id)?.quantity || 0;
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = round2(cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0));
  const deliveryFee =
    !settings || subtotal === 0 || subtotal >= settings.free_delivery_from ? 0 : settings.delivery_fee;
  const productName = (p: Product) => nameIn(p, lang);
  const categoryName = (c: Category) => categoryIn(c, lang);
  const getCategory = (id: number | null) => categories.find((c) => c.id === id);
  const categoryLabel = (id: number | null) => {
    const match = getCategory(id);
    return match ? categoryName(match) : "SOHOFI BRICO";
  };
  const unitLabel = (unit?: string) => (!unit || unit === "piece" ? t.unitPiece : unit);

  /** Adds up to the per-line limit; returns how many units were actually added. */
  const addToCart = (p: Product, n = 1) => {
    const limit = lineLimit(p, settings);
    const current = quantityOf(p.id);
    const added = Math.max(0, Math.min(limit, current + n) - current);
    if (added === 0) {
      notify({ tone: "warn", title: t.maxReached, text: productName(p) });
      return 0;
    }
    setCart((old) =>
      old.some((line) => line.product.id === p.id)
        ? old.map((line) => (line.product.id === p.id ? { ...line, quantity: line.quantity + added } : line))
        : [...old, { product: p, quantity: added }],
    );
    notify({
      tone: added < n ? "warn" : "ok",
      title: added < n ? t.maxReached : t.added,
      text: `${added} × ${productName(p)}`,
      action: { label: t.viewCartAction, run: () => setCartOpen(true) },
    });
    return added;
  };
  const setLine = (id: number, n: number) =>
    setCart((old) =>
      n <= 0
        ? old.filter((line) => line.product.id !== id)
        : old.map((line) =>
            line.product.id === id ? { ...line, quantity: Math.min(lineLimit(line.product, settings), n) } : line,
          ),
    );

  /* checkout */
  const [checkout, setCheckout] = useState<CheckoutSession | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [cartError, setCartError] = useState("");
  const startCheckout = async () => {
    setCartError("");
    setCheckoutBusy(true);
    try {
      const fresh = await fetchCatalog(true);
      const result = reconcileCart(cart, catalog, fresh);
      setCatalog(fresh);
      setCart(result.cart as CartLine[]);
      setCheckout({
        id: Date.now(),
        reviewRequired: result.changed,
        error: result.cart.length === 0 ? t.stockError : "",
      });
      setCartOpen(false);
    } catch {
      setCartError(t.errNetwork);
    } finally {
      setCheckoutBusy(false);
    }
  };
  const closeCheckout = useCallback(() => setCheckout(null), []);

  /* orders */
  const [recentOrders, setRecentOrders] = useState<string[]>(() =>
    storedJson(STORAGE_KEYS.orders, [], isStringArray),
  );
  useEffect(() => {
    store(STORAGE_KEYS.orders, JSON.stringify(recentOrders));
  }, [recentOrders]);
  const completeOrder = (order: Order) => {
    setRecentOrders((old) => [order.order_number, ...old.filter((n) => n !== order.order_number)].slice(0, 10));
    setCart([]);
    setCheckout(null);
    setCartOpen(false);
    nav("orders");
    setSuccessOrder(order);
  };

  /* recently viewed */
  const [viewed, setViewed] = useState<number[]>(() => storedJson(STORAGE_KEYS.viewed, [], isNumberArray));
  useEffect(() => {
    store(STORAGE_KEYS.viewed, JSON.stringify(viewed));
  }, [viewed]);
  const markViewed = useCallback(
    (id: number) => setViewed((old) => (old[0] === id ? old : [id, ...old.filter((x) => x !== id)].slice(0, 12))),
    [],
  );

  return {
    lang,
    setLang,
    t,
    fill,
    catalog,
    setCatalog,
    loading,
    catalogError,
    retryCatalog,
    fetchCatalog,
    products,
    categories,
    settings,
    view,
    productId,
    nav,
    filters,
    setFilters,
    resetFilters,
    goCatalog,
    searchIndex,
    bestSellers,
    toasts,
    notify,
    dismiss,
    cart,
    setCart,
    cartOpen,
    setCartOpen,
    quantityOf,
    count,
    subtotal,
    deliveryFee,
    addToCart,
    setLine,
    productName,
    categoryName,
    getCategory,
    categoryLabel,
    unitLabel,
    checkout,
    checkoutBusy,
    cartError,
    startCheckout,
    closeCheckout,
    recentOrders,
    completeOrder,
    successOrder,
    setSuccessOrder,
    viewed,
    markViewed,
  };
}

export type Shop = ReturnType<typeof useShopState>;
const ShopContext = createContext<Shop | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const value = useShopState();
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const value = useContext(ShopContext);
  if (!value) throw new Error("useShop must be used inside <ShopProvider>");
  return value;
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
