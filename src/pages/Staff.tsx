import {
  ArrowRight,
  Ban,
  Check,
  ChevronRight,
  LogIn,
  LogOut,
  Package,
  Phone,
  RefreshCw,
  Search,
  Store,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../components/Dialog";
import { Kicker, StatusTimeline } from "../components/Primitives";
import { useDocumentTitle, useShop } from "../lib/context";
import type { Dict } from "../lib/i18n";
import {
  API,
  type Order,
  type StaffOrder,
  type StaffOrderDetail,
  type StaffOrderEvent,
  formatDate,
  isEmail,
  money,
  store,
  stored,
  unstore,
} from "../lib/shop";
import "../styles/staff.css";

const STAFF_TOKEN_KEY = "sohofi-staff-token";
type StaffProfile = { id: number; name: string; email: string; role: string };
type Filter = "queue" | "all" | Order["status"];
type Counts = Record<string, number>;

const FILTERS: Filter[] = ["queue", "pending", "confirmed", "shipped", "delivered", "cancelled", "all"];
const STATUS_KEYS = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;
const EVENT_KEYS: Record<StaffOrderEvent["type"], keyof Dict> = {
  created: "staffEventCreated",
  confirmed: "staffEventConfirmed",
  shipped: "staffEventShipped",
  delivered: "staffEventDelivered",
  cancelled: "staffEventCancelled",
  expired: "staffEventExpired",
  note: "staffEventNote",
  notified: "staffEventNotified",
};
/** One customer-message outcome returned by a status change. */
type Notified = { channel: "email" | "whatsapp"; ok: boolean; to: string };


const statusLabel = (status: string, t: Dict) =>
  STATUS_KEYS.includes(status as (typeof STATUS_KEYS)[number]) ? t[status as (typeof STATUS_KEYS)[number]] : status;

/** Seconds-level countdown for a pending order's stock hold ("il reste 12 min"). */
const holdState = (order: StaffOrder, now: number) => {
  if (order.status === "delivered") return "consumed" as const;
  if (order.status === "cancelled") return "released" as const;
  if (order.status === "confirmed" || order.status === "shipped") return "frozen" as const;
  if (!order.reservation_expires_at) return "frozen" as const;
  const left = new Date(order.reservation_expires_at).getTime() - now;
  return left <= 0 ? ("lapsed" as const) : ("running" as const);
};

/**
 * Staff back office at /equipe: sign in, work the queue of online orders, and confirm,
 * ship, deliver or cancel them. It lives on its own lazy-loaded chunk with its own token
 * (a "staff" bearer, separate from customer sessions), so shopper pages never pay for it.
 */
export default function StaffPage() {
  const { t, fill, nav, lang } = useShop();
  useDocumentTitle(t.staffTitleDoc);

  const [token, setToken] = useState<string>(() => (API ? stored(STAFF_TOKEN_KEY) || "" : ""));
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const [filter, setFilter] = useState<Filter>("queue");
  // Search text as typed, and the trimmed version that actually drives the query.
  const [search, setSearch] = useState("");
  const query = search.trim();
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [counts, setCounts] = useState<Counts>({});
  const [listState, setListState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selectedNumber, setSelectedNumber] = useState("");
  const [detail, setDetail] = useState<StaffOrderDetail | null>(null);
  const [detailState, setDetailState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [note, setNote] = useState("");
  const [actionBusy, setActionBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionDone, setActionDone] = useState<"" | "done" | "sent" | "nothing">("");
  const [notices, setNotices] = useState<Notified[]>([]);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  /* ---------- API helper: every staff call carries the staff bearer ---------- */
  const request = useCallback(
    async (path: string, init: { method?: string; body?: Record<string, unknown> } = {}, keep = true) => {
      if (!API) throw new Error(t.staffOffline);
      let res: Response;
      try {
        res = await fetch(`${API}/api/staff/${path}`, {
          method: init.method || "GET",
          headers: {
            ...(keep && token ? { Authorization: `Bearer ${token}` } : {}),
            ...(init.body ? { "Content-Type": "application/json" } : {}),
          },
          ...(init.body ? { body: JSON.stringify(init.body) } : {}),
        });
      } catch {
        throw new Error(t.errNetwork);
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setStaff(null);
        setToken("");
        unstore(STAFF_TOKEN_KEY);
        throw new Error(t.staffSessionExpired);
      }
      if (res.status === 503) throw new Error(t.staffOffline);
      if (res.status === 429) throw new Error(t.authTooMany);
      if (!res.ok || !data.success) throw new Error(data.error || t.errNetwork);
      return data;
    },
    [t, token],
  );

  /* ---------- session: validate a stored token, then load the queue ---------- */
  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetch(`${API}/api/staff/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!alive) return;
        if (!res.ok) {
          setToken("");
          unstore(STAFF_TOKEN_KEY);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (alive && data.success && data.staff) setStaff(data.staff as StaffProfile);
      })
      .catch(() => {
        /* API unreachable: stay signed out until it answers again */
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const loadQueue = useCallback(
    async (searchText = query) => {
      if (!staff) return;
      setListState("loading");
      try {
        const params = new URLSearchParams({ status: filter });
        if (searchText) params.set("q", searchText);
        const data = await request(`orders?${params.toString()}`);
        setOrders((data.orders as StaffOrder[]) || []);
        setCounts((data.counts as Counts) || {});
        setListState("ready");
      } catch (err) {
        if (!String((err as Error).message).includes(t.staffSessionExpired)) setListState("error");
        else setListState("idle");
      }
    },
    [filter, query, request, staff, t.staffSessionExpired],
  );

  // Filter changes load at once; typing waits a beat so a search does not fire per key.
  useEffect(() => {
    if (!staff) return;
    if (!query) {
      void loadQueue("");
      return;
    }
    const timer = window.setTimeout(() => void loadQueue(query), 300);
    return () => window.clearTimeout(timer);
  }, [staff, query, loadQueue]);

  // Keep the hold countdown fresh while the queue is open.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDetail = useCallback(
    async (number: string) => {
      setSelectedNumber(number);
      setDetailState("loading");
      setActionError("");
      setActionDone("");
      setNotices([]);
      try {
        const data = await request(`orders/${encodeURIComponent(number)}`);
        setDetail(data.order as StaffOrderDetail);
        setDetailState("ready");
      } catch {
        setDetail(null);
        setDetailState("error");
      }
    },
    [request],
  );

  // Auto-select the top order so the detail pane is never empty on wide screens.
  useEffect(() => {
    if (listState !== "ready") return;
    if (selectedNumber && orders.some((order) => order.order_number === selectedNumber)) return;
    const first = orders[0]?.order_number;
    if (first) void loadDetail(first);
    else {
      setSelectedNumber("");
      setDetail(null);
      setDetailState("idle");
    }
  }, [listState, orders, selectedNumber, loadDetail]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    setLoginError("");
    if (!isEmail(email.trim()) || !password) {
      if (!isEmail(email.trim())) emailRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const data = await request("login", { method: "POST", body: { email: email.trim(), password } }, false);
      setToken(data.token as string);
      store(STAFF_TOKEN_KEY, data.token as string);
      setStaff(data.staff as StaffProfile);
      setPassword("");
      setLoginError("");
    } catch (err) {
      const message = err instanceof Error ? err.message : t.staffBadCredentials;
      setLoginError(message.includes(t.errNetwork) || message.includes(t.authTooMany) ? message : t.staffBadCredentials);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await request("logout", { method: "POST" });
    } catch {
      /* already signed out locally */
    }
    setToken("");
    setStaff(null);
    setOrders([]);
    setDetail(null);
    setSelectedNumber("");
    unstore(STAFF_TOKEN_KEY);
  }

  /** Run a fulfilment action, then refresh both panes. */
  async function act(action: "confirm" | "ship" | "deliver" | "cancel" | "note") {
    if (!detail) return;
    const number = detail.order_number;
    setActionBusy(action);
    setActionError("");
    setActionDone("");
    setNotices([]);
    try {
      const body = action === "note" ? { note } : { note: note.trim() || undefined };
      const data = await request(`orders/${encodeURIComponent(number)}/${action}`, { method: "POST", body });
      setDetail(data.order as StaffOrderDetail);
      setDetailState("ready");
      setNote("");
      // Status changes tell the customer: show what actually went out (or that nothing is set up).
      const sent = Array.isArray(data.notifications) ? (data.notifications as Notified[]) : [];
      setNotices(sent);
      setActionDone(sent.length === 0 && action !== "note" ? "nothing" : sent.length > 0 ? "sent" : "done");
      setCancelOpen(false);
      await loadQueue();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t.staffActionFailed);
    } finally {
      setActionBusy("");
    }
  }

  const filterLabel = (value: Filter) =>
    value === "queue"
      ? t.staffFilterQueue
      : value === "all"
        ? t.staffFilterAll
        : statusLabel(value, t);
  const filterCount = (value: Filter) =>
    value === "queue" ? counts.queue : value === "all" ? counts.all : counts[value];
  const items = detail?.items ?? [];
  const hold = detail ? holdState(detail, now) : null;
  const canConfirm = detail?.status === "pending";
  const canShip = detail?.status === "confirmed";
  const canDeliver = detail?.status === "shipped" || detail?.status === "confirmed";
  const canCancel = detail?.status === "pending" || detail?.status === "confirmed";
  const dateOf = (value: string) => formatDate(value, lang) || value;
  const crumbs = useMemo(
    () => (
      <nav className="crumbs" aria-label={t.mainNav}>
        <button type="button" onClick={() => nav("home")}>
          {t.home}
        </button>
        <ChevronRight size={12} className="flip-rtl" />
        <span aria-current="page">{t.staffTitle}</span>
      </nav>
    ),
    [nav, t.home, t.mainNav, t.staffTitle],
  );

  return (
    <section className="orders staff">
      <header className="page-head orders-head staff-head">
        <div className="shell">
          {crumbs}
          <div className="page-head-row">
            <div className="page-head-copy">
              <Kicker tone="orange">{t.staffKicker}</Kicker>
              <h1 className="page-title">{staff ? t.staffTitle : t.staffLoginTitle}</h1>
              <p className="page-lede">{staff ? t.staffSelectHint : t.staffLoginLede}</p>
            </div>
            {staff && (
              <div className="staff-head-side">
                <span className="staff-who">
                  <UserRound size={15} strokeWidth={2.2} />
                  {staff.name} · {staff.role}
                </span>
                <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
                  <LogOut size={16} strokeWidth={2.2} />
                  {t.staffSignOut}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="shell staff-body">
        {!staff ? (
          <div className="track-card staff-login">
            <div className="track-card-band">
              <span>{t.staffSignIn}</span>
              <span>SB · STAFF</span>
            </div>
            <form className="track-card-body" onSubmit={login} noValidate>
              {!API && <p className="form-alert is-soft">{t.staffOffline}</p>}
              <div className={`field${showErrors && !isEmail(email.trim()) ? " is-invalid" : ""}`}>
                <label htmlFor="staff-email">{t.staffEmail}</label>
                <input
                  ref={emailRef}
                  id="staff-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  dir="ltr"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={showErrors && !isEmail(email.trim()) ? true : undefined}
                  data-autofocus
                />
              </div>
              <div className={`field${showErrors && !password ? " is-invalid" : ""}`}>
                <label htmlFor="staff-password">{t.staffPassword}</label>
                <input
                  id="staff-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              {loginError && (
                <p className="form-alert" role="alert">
                  {loginError}
                </p>
              )}
              <div className="track-actions">
                <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !API}>
                  <LogIn size={17} strokeWidth={2.2} />
                  {busy ? t.staffBusy : t.staffSignIn}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="staff-grid">
            <div className="staff-queue">
              <div className="staff-toolbar">
                <div className="staff-search">
                  <Search size={16} strokeWidth={2.2} aria-hidden="true" />
                  <input
                    id="staff-search"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t.staffSearchPlaceholder}
                    aria-label={t.staffSearchLabel}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {search && (
                    <button
                      type="button"
                      className="staff-search-clear"
                      onClick={() => setSearch("")}
                      aria-label={t.staffSearchClear}
                    >
                      <X size={15} strokeWidth={2.4} />
                    </button>
                  )}
                </div>
                <div className="staff-tabs" role="tablist" aria-label={t.staffTitle}>
                  {FILTERS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={filter === value}
                      className={`staff-tab${filter === value ? " is-active" : ""}`}
                      onClick={() => setFilter(value)}
                    >
                      {filterLabel(value)}
                      <b>{filterCount(value) ?? 0}</b>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="staff-refresh"
                    onClick={() => void loadQueue()}
                    aria-label={t.staffRefresh}
                    disabled={listState === "loading"}
                  >
                    <RefreshCw size={15} strokeWidth={2.2} />
                  </button>
                </div>
              </div>

              {query && listState !== "loading" && (
                <p className="staff-search-note">
                  {fill(t.staffSearchCount, { count: orders.length, query })}
                  {" · "}
                  {t.staffSearchHint}
                </p>
              )}
              {listState === "loading" && (
                <p className="staff-state">{query ? t.staffSearching : t.staffLoading}</p>
              )}
              {listState === "error" && (
                <p className="form-alert" role="alert">
                  {t.errNetwork}
                </p>
              )}
              {listState === "ready" && orders.length === 0 && (
                <p className="staff-state">
                  {query ? fill(t.staffSearchEmpty, { query }) : filter === "queue" ? t.staffEmptyQueue : t.staffEmptyFilter}
                </p>
              )}
              {orders.length > 0 && (
                <ul className="staff-list">
                  {orders.map((order) => {
                    const state = holdState(order, now);
                    return (
                      <li key={order.order_number}>
                        <button
                          type="button"
                          className={`staff-row${selectedNumber === order.order_number ? " is-active" : ""}`}
                          aria-current={selectedNumber === order.order_number ? "true" : undefined}
                          onClick={() => void loadDetail(order.order_number)}
                        >
                          <span className="staff-row-top">
                            <b>{order.order_number}</b>
                            <span className={`status-chip status-${order.status}`}>{statusLabel(order.status, t)}</span>
                          </span>
                          <span className="staff-row-mid">
                            <span>{order.customer.name}</span>
                            <span aria-hidden="true">·</span>
                            <span>{order.delivery.method === "pickup" ? t.storePickup : order.delivery.city || t.homeDelivery}</span>
                          </span>
                          <span className="staff-row-bottom">
                            <small>{dateOf(order.created_at)}</small>
                            <b>
                              {money(order.total)} {t.currency}
                            </b>
                          </span>
                          {state === "running" && (
                            <span className="staff-row-hold">
                              {fill(t.staffHoldUntil, { time: dateOf(order.reservation_expires_at as string) })}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="staff-detail">
              {!detail && detailState !== "loading" && <p className="staff-state">{t.staffSelectHint}</p>}
              {detailState === "loading" && <p className="staff-state">{t.staffLoading}</p>}
              {detailState === "error" && (
                <p className="form-alert" role="alert">
                  {t.staffActionFailed}
                </p>
              )}
              {detail && (
                <article className="track-card staff-card">
                  <div className="track-card-band">
                    <span>{detail.order_number}</span>
                    <span className={`status-chip status-${detail.status} staff-chip`}>{statusLabel(detail.status, t)}</span>
                  </div>
                  <div className="track-card-body">
                    {actionError && (
                      <p className="form-alert" role="alert">
                        {actionError}
                      </p>
                    )}
                    {actionDone && (
                      <div className="staff-done">
                        <p className="staff-done-line">
                          <Check size={15} strokeWidth={3} />
                          {t.staffActionDone}
                        </p>
                        {actionDone === "nothing" && <p className="staff-done-note">{t.staffNotifyNone}</p>}
                        {notices.length > 0 && (
                          <ul className="staff-notices">
                            {notices.map((notice) => (
                              <li key={notice.channel} className={notice.ok ? "is-ok" : "is-fail"}>
                                {notice.ok ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
                                <span>
                                  {notice.channel === "email"
                                    ? notice.ok
                                      ? t.staffNotifyEmailOk
                                      : t.staffNotifyEmailFail
                                    : notice.ok
                                      ? t.staffNotifyWhatsappOk
                                      : t.staffNotifyWhatsappFail}
                                  <small dir="ltr">{notice.to}</small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="staff-facts">
                      <div>
                        <span>{t.staffOrderCustomer}</span>
                        <b>{detail.customer.name}</b>
                        <small className="staff-tag">
                          {detail.customer.id ? t.staffAccount : t.staffGuest}
                          {detail.customer.id ? ` #${detail.customer.id}` : ""}
                        </small>
                      </div>
                      <div>
                        <span>{t.phone}</span>
                        <b dir="ltr">
                          <Phone size={14} strokeWidth={2.2} />
                          <a href={`tel:${detail.customer.phone}`}>{detail.customer.phone}</a>
                        </b>
                        {detail.customer.email && (
                          <small dir="ltr">
                            <a href={`mailto:${detail.customer.email}`}>{detail.customer.email}</a>
                          </small>
                        )}
                      </div>
                      <div>
                        <span>{t.staffOrderDelivery}</span>
                        <b>
                          {detail.delivery.method === "pickup" ? (
                            <>
                              <Store size={14} strokeWidth={2.2} /> {t.storePickup}
                            </>
                          ) : (
                            <>
                              <Truck size={14} strokeWidth={2.2} /> {t.homeDelivery}
                            </>
                          )}
                        </b>
                        {detail.delivery.method === "delivery" && (
                          <small>
                            {detail.delivery.address}, {detail.delivery.city}
                          </small>
                        )}
                      </div>
                      <div>
                        <span>{t.total}</span>
                        <b>
                          {money(detail.total)} {t.currency}
                        </b>
                        <small>
                          {detail.items_count} {t.items} · {detail.delivery_fee === 0 ? t.pickupFree : `${money(detail.delivery_fee)} ${t.currency}`}
                        </small>
                      </div>
                    </div>

                    <p className={`staff-hold is-${hold}`}>
                      {hold === "running" &&
                        fill(t.staffHoldUntil, { time: dateOf(detail.reservation_expires_at as string) })}
                      {hold === "frozen" && t.staffHoldFrozen}
                      {hold === "consumed" && t.staffHoldConsumed}
                      {hold === "lapsed" && t.cancelledText}
                      {hold === "released" && t.staffEventCancelled}
                    </p>

                    {detail.notes && (
                      <div className="staff-notes">
                        <span>{t.staffOrderNotes}</span>
                        <p>{detail.notes}</p>
                      </div>
                    )}

                    <div className="staff-section">
                      <h2>{t.staffOrderItems}</h2>
                      <ul className="staff-items">
                        {items.map((item) => (
                          <li key={item.product_id}>
                            <span className="q">{item.quantity}×</span>
                            <span>
                              {item.name}
                              <small>SB-{String(item.product_id).padStart(4, "0")}</small>
                            </span>
                            <b>
                              {money(item.line_total ?? item.quantity * item.unit_price)} {t.currency}
                            </b>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="staff-section">
                      <h2>{t.status}</h2>
                      <StatusTimeline status={detail.status} t={t} />
                    </div>

                    {(canConfirm || canShip || canDeliver || canCancel || detail.status === "delivered") && (
                      <div className="staff-actions">
                        <div className="field staff-note">
                          <label htmlFor="staff-note">{t.staffNoteLabel}</label>
                          <input
                            id="staff-note"
                            name="note"
                            value={note}
                            maxLength={500}
                            placeholder={t.staffNotePlaceholder}
                            onChange={(event) => setNote(event.target.value)}
                          />
                        </div>
                        <div className="track-actions">
                          {canConfirm && (
                            <button
                              type="button"
                              className="btn btn-primary btn-lg"
                              disabled={Boolean(actionBusy)}
                              onClick={() => void act("confirm")}
                            >
                              <Check size={17} strokeWidth={2.4} />
                              {actionBusy === "confirm" ? t.staffBusy : t.staffActionConfirm}
                            </button>
                          )}
                          {canShip && (
                            <button
                              type="button"
                              className="btn btn-ink btn-lg"
                              disabled={Boolean(actionBusy)}
                              onClick={() => void act("ship")}
                            >
                              <Truck size={17} strokeWidth={2.2} />
                              {actionBusy === "ship" ? t.staffBusy : t.staffActionShip}
                            </button>
                          )}
                          {canDeliver && (
                            <button
                              type="button"
                              className="btn btn-ink btn-lg"
                              disabled={Boolean(actionBusy)}
                              onClick={() => void act("deliver")}
                            >
                              <Package size={17} strokeWidth={2.2} />
                              {actionBusy === "deliver" ? t.staffBusy : t.staffActionDeliver}
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-lg staff-cancel-btn"
                              disabled={Boolean(actionBusy)}
                              onClick={() => setCancelOpen(true)}
                            >
                              <Ban size={17} strokeWidth={2.2} />
                              {t.staffActionCancel}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-lg"
                            disabled={actionBusy === "note" || note.trim().length < 2}
                            onClick={() => void act("note")}
                          >
                            {t.staffNoteAdd}
                            <ArrowRight size={16} className="flip-rtl" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="staff-section">
                      <h2>{t.staffOrderTimeline}</h2>
                      <ol className="staff-events">
                        {(detail.events || []).map((event) => (
                          <li key={event.id} className={`staff-event is-${event.type}`}>
                            <span className="staff-event-dot" aria-hidden="true" />
                            <div>
                              <b>{t[EVENT_KEYS[event.type]] ?? event.type}</b>
                              <small>
                                {dateOf(event.created_at)}
                                {" · "}
                                {event.actor_name ? fill(t.staffBy, { name: event.actor_name }) : t.staffSystem}
                              </small>
                              {event.note && <p>{event.note}</p>}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                </article>
              )}
            </div>
          </div>
        )}
      </div>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} labelledBy="staff-cancel-title" variant="sheet">
        <div className="panel-head">
          <div>
            <Kicker tone="orange">{t.staffActionCancel}</Kicker>
            <h2 id="staff-cancel-title">{t.staffCancelTitle}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={() => setCancelOpen(false)} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>
        <div className="panel-scroll staff-cancel-body">
          <p>{t.staffCancelText}</p>
          {detail && <b className="staff-cancel-number">{detail.order_number}</b>}
        </div>
        <div className="panel-foot staff-cancel-foot">
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setCancelOpen(false)}>
            {t.staffCancelKeep}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-block staff-cancel-btn"
            disabled={Boolean(actionBusy)}
            onClick={() => void act("cancel")}
          >
            <Ban size={17} strokeWidth={2.2} />
            {actionBusy === "cancel" ? t.staffBusy : t.staffCancelYes}
          </button>
        </div>
      </Dialog>
    </section>
  );
}
