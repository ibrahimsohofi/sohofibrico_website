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
  AUTH_PATHS,
  type CartLine,
  type Catalog,
  type Category,
  type Customer,
  type Order,
  PAGE_PATHS,
  type Product,
  STAFF_PATH,
  STORAGE_KEYS,
  type VerifyDelivery,
  type View,
  fill,
  isAuthView,
  isCustomer,
  isInfoView,
  isNumberArray,
  isStringArray,
  lineLimit,
  productIdFromPath,
  round2,
  setImagesAvailable,
  store,
  stored,
  storedJson,
  unstore,
  viewFromPath,
} from "./shop";
import { reconcileCart } from "./shopBrowserState.mjs";
import { applySeo } from "./seo";

/* ---------------- catalogue filters <-> URL ---------------- */
export type Sort = "relevance" | "best" | "price-asc" | "price-desc" | "name";
export const SORTS: Sort[] = ["relevance", "best", "price-asc", "price-desc", "name"];
export type Filters = {
  query: string;
  category: string;
  /** "all" or the exact brand name (products carry `brand` when the catalogue has one). */
  brand: string;
  maxPrice: number | null;
  inStock: boolean;
  /** Only the products saved in the browser wishlist. */
  favourites: boolean;
  sort: Sort;
};
export const EMPTY_FILTERS: Filters = {
  query: "",
  category: "all",
  brand: "all",
  maxPrice: null,
  inStock: false,
  favourites: false,
  sort: "relevance",
};
export const filtersFromSearch = (search: string): Filters => {
  const params = new URLSearchParams(search);
  const max = Number(params.get("max"));
  const sort = params.get("sort") as Sort;
  return {
    query: params.get("q") || "",
    category: params.get("category") || "all",
    brand: params.get("brand") || "all",
    maxPrice: Number.isFinite(max) && max > 0 ? max : null,
    inStock: params.get("stock") === "1",
    favourites: params.get("fav") === "1",
    sort: SORTS.includes(sort) ? sort : "relevance",
  };
};
export const filtersToSearch = (f: Filters) => {
  const params = new URLSearchParams();
  if (f.query.trim()) params.set("q", f.query.trim());
  if (f.category !== "all") params.set("category", f.category);
  if (f.brand !== "all") params.set("brand", f.brand);
  if (f.maxPrice !== null) params.set("max", String(f.maxPrice));
  if (f.inStock) params.set("stock", "1");
  if (f.favourites) params.set("fav", "1");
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
  const [catalog, setCatalogState] = useState<Catalog | null>(null);
  // Every catalogue path goes through here so product photos are skipped before first paint
  // when the API has no uploads folder (settings.images_available === false).
  const setCatalog = useCallback((next: Catalog | null) => {
    if (next) setImagesAvailable(next.settings?.images_available !== false);
    setCatalogState(next);
  }, []);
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
    setImagesAvailable(next.settings?.images_available !== false);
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
  }, [fetchCatalog, setCatalog]);
  useEffect(() => {
    let alive = true;
    fetchCatalog()
      .then((next) => alive && setCatalog(next))
      .catch(() => alive && setCatalogError(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchCatalog, setCatalog]);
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
  // Phone the freshly placed order was sent with (guest checkout only): lets the guest cancel
  // it from the receipt without typing it again. Never persisted, cleared on navigation.
  const [successPhone, setSuccessPhone] = useState("");

  const nav = useCallback((next: View, id?: number) => {
    const url =
      next === "product" && id
        ? `/produit/${id}`
        : next === "catalog"
          ? `/catalogue${filtersToSearch(filtersRef.current)}`
          : next === "orders"
            ? "/commandes"
            : next === "staff"
              ? STAFF_PATH
              : isAuthView(next)
                ? AUTH_PATHS[next]
                : isInfoView(next)
                  ? PAGE_PATHS[next]
                  : next === "notFound"
                    ? `${location.pathname}${location.search}`
                    : "/";
    if (`${location.pathname}${location.search}` !== url) history.pushState({}, "", url);
    setView(next);
    setProductId(next === "product" ? (id ?? null) : null);
    setSuccessOrder(null);
    setSuccessPhone("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  useEffect(() => {
    const pop = () => {
      const next = viewFromPath(location.pathname);
      setView(next);
      setProductId(next === "product" ? productIdFromPath(location.pathname) : null);
      if (next === "catalog") setFiltersState(filtersFromSearch(location.search));
      setSuccessOrder(null);
      setSuccessPhone("");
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
  // Same rule as the API (`deliveryFeeFor`): a threshold of 0 means "never free",
  // so an empty cart or a positive threshold reached are the only free cases.
  const deliveryFee =
    !settings || subtotal === 0 || (settings.free_delivery_from > 0 && subtotal >= settings.free_delivery_from)
      ? 0
      : settings.delivery_fee;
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
  const completeOrder = (order: Order, phone?: string) => {
    setRecentOrders((old) => [order.order_number, ...old.filter((n) => n !== order.order_number)].slice(0, 10));
    setCart([]);
    setCheckout(null);
    setCartOpen(false);
    nav("orders");
    setSuccessOrder(order);
    setSuccessPhone(phone || "");
  };

  /* customer account (sign-up / sign-in) */
  const [customer, setCustomer] = useState<Customer | null>(() =>
    API ? storedJson(STORAGE_KEYS.customer, null, isCustomer) : null,
  );
  const [authToken, setAuthToken] = useState<string>(() => (API ? stored(STORAGE_KEYS.auth) || "" : ""));
  const dropAuth = useCallback(() => {
    setCustomer(null);
    setAuthToken("");
    unstore(STORAGE_KEYS.auth);
    unstore(STORAGE_KEYS.customer);
  }, []);
  const keepAuth = useCallback((token: string, user: Customer) => {
    setAuthToken(token);
    setCustomer(user);
    store(STORAGE_KEYS.auth, token);
    store(STORAGE_KEYS.customer, JSON.stringify(user));
  }, []);
  // A stored token is only a hint: ask the API who it belongs to, and drop it once revoked.
  useEffect(() => {
    if (!authToken || !API) return;
    let alive = true;
    fetch(`${API}/api/shop/auth/me`, { headers: { Authorization: `Bearer ${authToken}` } })
      .then(async (res) => {
        if (!alive) return;
        if (res.status === 401 || res.status === 403 || res.status === 503) {
          dropAuth();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (alive && res.ok && data.success && isCustomer(data.user)) {
          setCustomer(data.user);
          store(STORAGE_KEYS.customer, JSON.stringify(data.user));
        }
      })
      .catch(() => {
        /* API unreachable: keep the cached session until it answers again */
      });
    return () => {
      alive = false;
    };
  }, [authToken, dropAuth]);

  /** Account API failures carry the field the server blamed, so forms can localise the message. */
  const authFailed = (message: string, field?: string) => {
    const error = new Error(message) as Error & { field?: string };
    error.field = field;
    return error;
  };
  /** POST/GET to the account API; network and error responses become thrown Errors with shop copy. */
  const authRequest = async (path: string, body?: Record<string, unknown>, token = "") => {
    if (!API) throw authFailed(t.authOffline);
    let res: Response;
    try {
      res = await fetch(`${API}/api/shop/auth/${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw authFailed(t.errNetwork);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      const field = typeof data.field === "string" ? data.field : undefined;
      if (res.status === 429) throw authFailed(t.authTooMany, field);
      if (res.status === 503) throw authFailed(t.authOffline, field);
      if (res.status === 409) throw authFailed(t.authEmailTaken, "email");
      if (res.status === 401) throw authFailed(t.authBadCredentials, "password");
      throw authFailed(data.error || t.errNetwork, field);
    }
    return data;
  };
  const signup = async (input: { name: string; email: string; phone?: string; password: string }) => {
    const data = await authRequest("signup", input);
    if (!isCustomer(data.user) || typeof data.token !== "string") throw authFailed(t.errNetwork);
    keepAuth(data.token, data.user);
    // The new account is unverified: the API just sent an e-mail link and (if a phone was given)
    // a WhatsApp/SMS code. Guest orders are only attached once one of them is confirmed.
    const delivery = (data.verification || {}) as { email?: VerifyDelivery | null; phone?: VerifyDelivery | null };
    return { user: data.user, verification: { email: delivery.email ?? null, phone: delivery.phone ?? null } };
  };
  /** Re-send the verification link (e-mail) or code (phone) for the signed-in account. */
  const verifySend = async (channel: "email" | "phone"): Promise<VerifyDelivery> => {
    const data = await authRequest("verify/send", { channel }, authToken);
    return (data.delivery as VerifyDelivery) || "failed";
  };
  /**
   * Confirm an e-mail link token or a phone code. No session is needed: the token is the proof.
   * On success the cached customer is refreshed and the account's orders are re-loaded, because
   * the proven channel may have attached guest orders to the account.
   */
  const verifyConfirm = async (token: string, channel?: "email" | "phone") => {
    const data = await authRequest("verify/confirm", { token, ...(channel ? { channel } : {}) });
    if (isCustomer(data.user)) {
      setCustomer(data.user);
      store(STORAGE_KEYS.customer, JSON.stringify(data.user));
    }
    return {
      verified: data.verified === "phone" ? ("phone" as const) : ("email" as const),
      claimedOrders: Number(data.claimed_orders) || 0,
      user: isCustomer(data.user) ? data.user : null,
    };
  };
  const login = async (input: { email: string; password: string }) => {
    const data = await authRequest("login", input);
    if (!isCustomer(data.user) || typeof data.token !== "string") throw authFailed(t.errNetwork);
    keepAuth(data.token, data.user);
    return data.user;
  };
  /** Local sign-out first (so the UI never waits on the network); the API then revokes old tokens. */
  const logout = async () => {
    const token = authToken;
    dropAuth();
    notify({ tone: "ok", title: t.signedOutToast });
    if (!token || !API) return;
    try {
      await fetch(`${API}/api/shop/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      /* already signed out locally; the token simply expires on its own */
    }
  };
  /** Ask for a reset link; resolves with the channel the API reported (never with the link itself). */
  const forgotPassword = async (email: string) => {
    const data = await authRequest("forgot", { email: email.trim() });
    return data.delivery === "webhook" ? "webhook" : data.delivery === "console" ? "console" : "none";
  };
  const resetPassword = async (token: string, password: string) => {
    await authRequest("reset", { token, password });
  };

  /* the signed-in customer's own orders (GET /api/shop/orders) */
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myOrdersState, setMyOrdersState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const loadMyOrders = useCallback(async () => {
    if (!API || !authToken) {
      setMyOrders([]);
      setMyOrdersState("idle");
      return;
    }
    setMyOrdersState("loading");
    try {
      const res = await fetch(`${API}/api/shop/orders`, { headers: { Authorization: `Bearer ${authToken}` } });
      if (res.status === 401) {
        // Signed out on another device, or the password was reset: drop the stale session.
        dropAuth();
        setMyOrders([]);
        setMyOrdersState("idle");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !Array.isArray(data.orders)) throw new Error("Orders unavailable");
      setMyOrders(data.orders as Order[]);
      setMyOrdersState("ready");
    } catch {
      setMyOrdersState("error");
    }
  }, [authToken, dropAuth]);
  // Signing out (or losing the session) drops the account's order list with it.
  useEffect(() => {
    if (!customer) {
      setMyOrders([]);
      setMyOrdersState("idle");
    }
  }, [customer]);

  /**
   * Customer-side cancellation, only while the order is still pending. A signed-in shopper
   * is identified by the session; a guest order needs the phone it was placed with.
   * The cancelled order is patched into the account list and the success receipt at once.
   */
  const cancelOrder = async (orderNumber: string, phone?: string): Promise<Order> => {
    if (!API) throw new Error(t.errNetwork);
    let res: Response;
    try {
      res = await fetch(`${API}/api/shop/orders/${encodeURIComponent(orderNumber)}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(phone ? { phone } : {}),
      });
    } catch {
      throw new Error(t.errNetwork);
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.code === "SESSION_EXPIRED") {
      dropAuth();
      throw new Error(t.authSessionExpired);
    }
    if (res.status === 409) throw new Error(data.error || t.cancelOrderTooLate);
    if (!res.ok || !data.success) throw new Error(data.error || t.errNetwork);
    const updated = data.order as Order;
    setMyOrders((old) => old.map((order) => (order.order_number === updated.order_number ? updated : order)));
    setSuccessOrder((old) => (old && old.order_number === updated.order_number ? updated : old));
    return updated;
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

  /* wishlist / favourites: a browser-local list of product ids, newest first */
  const [wishlist, setWishlist] = useState<number[]>(() => storedJson(STORAGE_KEYS.wishlist, [], isNumberArray));
  useEffect(() => {
    store(STORAGE_KEYS.wishlist, JSON.stringify(wishlist));
  }, [wishlist]);
  const isFavourite = useCallback((id: number) => wishlist.includes(id), [wishlist]);
  const toggleFavourite = useCallback((id: number) => {
    setWishlist((old) => (old.includes(id) ? old.filter((x) => x !== id) : [id, ...old].slice(0, 200)));
  }, []);
  const favouriteCount = wishlist.length;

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
    successPhone,
    setSuccessOrder,
    viewed,
    markViewed,
    wishlist,
    favouriteCount,
    isFavourite,
    toggleFavourite,
    customer,
    authToken,
    signup,
    login,
    logout,
    expireSession: dropAuth,
    forgotPassword,
    resetPassword,
    verifySend,
    verifyConfirm,
    myOrders,
    myOrdersState,
    loadMyOrders,
    cancelOrder,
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

/**
 * Page metadata for the current route: title, description, Open Graph, Twitter
 * card, canonical and hreflang alternates (see `lib/seo`). Callers that only
 * pass a title keep the site's default description; the canonical/og:url always
 * track the live pathname.
 */
export function useDocumentTitle(title: string, description?: string) {
  useEffect(() => {
    applySeo({
      title,
      description,
      path: typeof window === "undefined" ? "/" : window.location.pathname,
    });
  }, [title, description]);
}
