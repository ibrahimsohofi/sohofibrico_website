import {
  ArrowRight,
  Ban,
  Banknote,
  Check,
  ChevronRight,
  LogIn,
  LogOut,
  MessageCircle,
  Package,
  Printer,
  RefreshCw,
  Search,
  Store,
  Truck,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { VerificationPanel } from "../components/AuthShell";
import { CopyButton, Kicker, StatusTimeline } from "../components/Primitives";
import { Barcode } from "../components/ProductVisual";
import { useDocumentTitle, useShop } from "../lib/context";
import {
  API,
  LIVE_ORDERING,
  type Order,
  formatDate,
  freeDeliveryFrom,
  money,
  normalisePhone,
  whatsappUrl,
} from "../lib/shop";
import type { Dict } from "../lib/i18n";

const STATUS_KEYS = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;
/** Translated status label, falling back to the raw server value for unknown states. */
const statusLabel = (order: Order, t: Dict) =>
  STATUS_KEYS.includes(order.status as (typeof STATUS_KEYS)[number])
    ? t[order.status as (typeof STATUS_KEYS)[number]]
    : order.status;
const itemCount = (order: Order) => order.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;

/** Stable numeric seed for the decorative barcode of an order number. */
const seedOf = (text: string) => [...text].reduce((sum, ch, i) => sum + ch.charCodeAt(0) * (i + 1), 0);

/**
 * Order slip. `phone` is only needed for a guest order: the API identifies a signed-in
 * shopper by their session, while a guest proves ownership with the phone used to order.
 */
function Receipt({ order, phone }: { order: Order; phone?: string }) {
  const { t, fill, lang, customer, cancelOrder, notify } = useShop();
  // The lookup receipt lives in page state, not the account list: keep the cancelled copy here
  // so it flips to "annulée" without a re-fetch. Every piece of local state is tagged with the
  // order number it belongs to, so switching rows never carries a confirmation to another order.
  const [cancelled, setCancelled] = useState<{ number: string; order: Order } | null>(null);
  const [confirmNumber, setConfirmNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<{ number: string; message: string } | null>(null);
  const number = order.order_number;
  const live = cancelled?.number === number ? cancelled.order : order;
  const confirming = confirmNumber === number;
  const canCancel = live.status === "pending" && LIVE_ORDERING && Boolean(customer || phone);
  const errorForThis = cancelError?.number === number ? cancelError.message : "";
  const date = formatDate(live.created_at, lang);
  const status = statusLabel(live, t);
  const pickup = live.delivery?.method === "pickup";
  const count = itemCount(live);
  const discount = Number(live.discount) || 0;

  async function confirmCancel() {
    setBusy(true);
    setCancelError(null);
    try {
      const updated = await cancelOrder(number, phone);
      setCancelled({ number, order: updated });
      setConfirmNumber(null);
      notify({ tone: "ok", title: t.cancelOrderDone, text: t.cancelOrderDoneText });
    } catch (err) {
      setCancelError({ number, message: err instanceof Error ? err.message : t.errNetwork });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="receipt-wrap">
        <article className="receipt" aria-label={`${t.orderNum} ${live.order_number}`}>
          <header className="receipt-head">
            <div>
              <span className="receipt-label">{t.orderNum}</span>
              <b className="receipt-number">{live.order_number}</b>
              <CopyButton text={live.order_number} label={t.copyNumber} copiedLabel={t.copied} />
            </div>
            <span className={`status-chip status-${live.status}`}>{status}</span>
          </header>
          {date && <p className="receipt-date">{fill(t.placedOn, { date })}</p>}

          <section className="receipt-section">
            <h3>{t.timeline}</h3>
            <StatusTimeline status={live.status} t={t} />
          </section>

          <section className="receipt-section">
            <h3>
              {t.orderedItems}
              <span>
                {count} {t.items}
              </span>
            </h3>
            <ul className="receipt-lines">
              {live.items?.map((item) => (
                <li key={item.product_id}>
                  <span className="q">{item.quantity}×</span>
                  <span>{item.name}</span>
                  <b>
                    {money(item.line_total ?? item.quantity * item.unit_price)} {t.currency}
                  </b>
                </li>
              ))}
            </ul>
          </section>

          <dl className="receipt-totals">
            <div>
              <dt>{t.subtotal}</dt>
              <dd>
                {money(live.subtotal)} {t.currency}
              </dd>
            </div>
            {discount > 0 && (
              <div className="discount">
                <dt>{live.promo_code ? fill(t.promoLine, { code: live.promo_code }) : t.discount}</dt>
                <dd className="is-discount">
                  −{money(discount)} {t.currency}
                </dd>
              </div>
            )}
            <div>
              <dt>{t.deliveryFee}</dt>
              <dd className={live.delivery_fee === 0 ? "is-free" : ""}>
                {live.delivery_fee === 0 ? t.free : `${money(live.delivery_fee)} ${t.currency}`}
              </dd>
            </div>
            <div className="grand">
              <dt>{t.total}</dt>
              <dd>
                {money(live.total)} <small>{t.currency}</small>
              </dd>
            </div>
          </dl>

          <footer className="receipt-foot">
            <Barcode id={seedOf(live.order_number)} />
            <span>
              {pickup ? <Store size={14} /> : <Truck size={14} />}
              {pickup ? t.storePickup : t.homeDelivery}
            </span>
            <span>
              <Banknote size={14} />
              {t.secure}
            </span>
          </footer>
        </article>
      </div>

      <div className="receipt-actions">
        <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
          <Printer size={17} strokeWidth={2.2} />
          {t.printReceipt}
        </button>
        {canCancel && !confirming && (
          <button type="button" className="btn btn-ghost btn-cancel-order" onClick={() => setConfirmNumber(number)}>
            <Ban size={17} strokeWidth={2.2} />
            {t.cancelOrder}
          </button>
        )}
      </div>
      {canCancel && !confirming && <p className="receipt-cancel-hint">{t.cancelOrderHint}</p>}
      {confirming && (
        <div className="receipt-confirm" role="alertdialog" aria-labelledby="cancel-order-title">
          <b id="cancel-order-title">{t.cancelOrderTitle}</b>
          <p>{t.cancelOrderText}</p>
          {errorForThis && (
            <p className="form-alert" role="alert">
              {errorForThis}
            </p>
          )}
          <div className="receipt-confirm-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setConfirmNumber(null);
                setCancelError(null);
              }}
              disabled={busy}
            >
              {t.cancelOrderKeep}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void confirmCancel()} disabled={busy}>
              {busy ? t.cancelOrderBusy : t.cancelOrderYes}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The signed-in shopper's orders, read from `GET /api/shop/orders`. The newest
 * order's receipt is shown under the list; picking another row swaps it.
 */
function AccountOrders() {
  const { t, fill, lang, goCatalog, customer, myOrders, myOrdersState, loadMyOrders } = useShop();
  const [selected, setSelected] = useState("");
  // "" means "follow the newest order", so a refresh never leaves the list without a receipt.
  const selectedOrder = myOrders.find((order) => order.order_number === selected) ?? myOrders[0] ?? null;

  return (
    <section className="account-orders" aria-labelledby="account-orders-title">
      <div className="track-card">
        <div className="track-card-band">
          <span id="account-orders-title">{t.orders}</span>
          <span>{myOrders.length ? fill(t.accountOrdersCount, { count: myOrders.length }) : "SB · CLIENT"}</span>
        </div>
        <div className="track-card-body">
          {myOrdersState === "loading" && <p className="account-orders-state">{t.accountOrdersLoading}</p>}
          {myOrdersState === "error" && (
            <>
              <p className="form-alert" role="alert">
                {t.errNetwork}
              </p>
              <div className="track-actions">
                <button type="button" className="btn btn-ghost" onClick={() => void loadMyOrders()}>
                  <RefreshCw size={16} strokeWidth={2.2} />
                  {t.accountOrdersRetry}
                </button>
              </div>
            </>
          )}
          {myOrdersState !== "loading" && myOrdersState !== "error" && myOrders.length === 0 && (
            <div className="account-orders-empty">
              <b>
                <Package size={18} strokeWidth={2.2} />
                {t.accountOrdersEmpty}
              </b>
              <p>{t.accountOrdersEmptyHint}</p>
              <button type="button" className="btn btn-primary" onClick={() => goCatalog()}>
                {t.browse}
                <ArrowRight size={17} className="flip-rtl" />
              </button>
            </div>
          )}
          {myOrders.length > 0 && (
            <ul className="account-orders-list">
              {myOrders.map((order) => {
                const date = formatDate(order.created_at, lang);
                const active = selectedOrder?.order_number === order.order_number;
                return (
                  <li key={order.order_number}>
                    <button
                      type="button"
                      className={`account-order${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      aria-label={fill(t.showReceipt, { number: order.order_number })}
                      onClick={() => setSelected(order.order_number)}
                    >
                      <span className="account-order-main">
                        <b>{order.order_number}</b>
                        <small>
                          {date}
                          {date && " · "}
                          {itemCount(order)} {t.items}
                        </small>
                      </span>
                      <span className={`status-chip status-${order.status}`}>{statusLabel(order, t)}</span>
                      <b className="account-order-total">
                        {money(order.total)} {t.currency}
                      </b>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {selectedOrder && <Receipt order={selectedOrder} />}
    </section>
  );
}

export function OrdersPage() {
  const {
    t,
    fill,
    nav,
    goCatalog,
    successOrder,
    successPhone,
    setSuccessOrder,
    recentOrders,
    settings,
    customer,
    logout,
    loadMyOrders,
    myOrders,
    myOrdersState,
  } = useShop();
  useDocumentTitle(customer && !successOrder ? t.titleMyOrders : t.titleOrders);
  // Signed-in shoppers get their account's orders; guests only have number + phone lookup.
  useEffect(() => {
    if (customer) void loadMyOrders();
  }, [customer, loadMyOrders]);
  // A signed-in shopper with no orders yet gets a call-to-action instead of the lookup form;
  // the lookup form is still one click away for an old guest order.
  const emptyAccount = Boolean(customer) && myOrdersState === "ready" && myOrders.length === 0;
  const [lookupOpen, setLookupOpen] = useState(false);
  const showLookup = !emptyAccount || lookupOpen;
  const [number, setNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [prefilled, setPrefilled] = useState("");
  const [numberError, setNumberError] = useState(false);
  const [phoneError, setPhoneError] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Order | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const wa = useMemo(() => whatsappUrl(t.whatsappIntro), [t]);

  const prefill = (value: string) => {
    setSuccessOrder(null);
    setNumber(value);
    setPrefilled(value);
    setNumberError(false);
    setError("");
    setFound(null);
    window.setTimeout(() => phoneRef.current?.focus(), 30);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const num = number.trim().toUpperCase();
    const ph = normalisePhone(phone);
    setNumberError(!num);
    setPhoneError(!ph);
    if (!num) return;
    if (!ph) {
      phoneRef.current?.focus();
      return;
    }
    setError("");
    setBusy(true);
    setFound(null);
    try {
      if (!API) throw new Error(t.errNetwork);
      const res = await fetch(`${API}/api/shop/orders/${encodeURIComponent(num)}?phone=${encodeURIComponent(ph)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || t.errNetwork);
      setFound(data.order as Order);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="orders">
      <header className="page-head orders-head">
        <div className="shell">
          <nav className="crumbs" aria-label={t.mainNav}>
            <button type="button" onClick={() => nav("home")}>
              {t.home}
            </button>
            <ChevronRight size={12} className="flip-rtl" />
            <span aria-current="page">{t.orders}</span>
          </nav>
          <div className="page-head-row">
            <div className="page-head-copy">
              <Kicker tone="orange">{t.kickerOrders}</Kicker>
              <h1 className="page-title">{successOrder ? t.orderSuccess : customer ? t.orders : t.track}</h1>
              <p className="page-lede">
                {successOrder ? t.orderThanks : customer ? t.accountOrdersLede : t.trackHint}
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className="shell orders-layout">
        <div className="orders-main">
          {successOrder ? (
            <div className="order-success">
              <div className="success-banner">
                <span className="success-check">
                  <Check size={22} strokeWidth={3} />
                </span>
                <div>
                  <b>{t.orderSuccess}</b>
                  <span>{t.orderThanks}</span>
                </div>
              </div>
              <Receipt order={successOrder} phone={customer ? undefined : successPhone || undefined} />
              <div className="success-actions">
                <button type="button" className="btn btn-ink" onClick={() => goCatalog()}>
                  {t.continue}
                  <ArrowRight size={17} className="flip-rtl" />
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setSuccessOrder(null)}>
                  {t.lookupAnother}
                </button>
              </div>
            </div>
          ) : (
            <>
              {!customer && (
                <div className="orders-cta">
                  <div className="orders-cta-copy">
                    <b>{t.ordersSignInCtaTitle}</b>
                    <p>{t.ordersSignInCtaText}</p>
                  </div>
                  <div className="orders-cta-actions">
                    <button type="button" className="btn btn-primary" onClick={() => nav("login")}>
                      <LogIn size={17} strokeWidth={2.2} />
                      {t.ordersSignInBtn}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => nav("signup")}>
                      {t.ordersCreateAccountBtn}
                    </button>
                  </div>
                </div>
              )}
              {customer && <VerificationPanel />}
              {customer && <AccountOrders />}
              {emptyAccount && !lookupOpen && (
                <p className="orders-lookup-offer">
                  {t.ordersOldGuestLookup}{" "}
                  <button type="button" className="link-quiet" onClick={() => setLookupOpen(true)}>
                    {t.ordersLookupOpenBtn}
                  </button>
                </p>
              )}
              {showLookup && (
              <form className="track-card orders-lookup" onSubmit={submit} noValidate>
                <div className="track-card-band">
                  <span>{t.track}</span>
                  <span>SOHOFI · N° ____</span>
                </div>
                <div className="track-card-body">
                  {!LIVE_ORDERING && <p className="form-alert is-soft">{t.trackOffline}</p>}
                  {prefilled && prefilled === number && (
                    <p className="track-prefilled">{fill(t.trackPrefilled, { number: prefilled })}</p>
                  )}
                  <div className="field-row">
                    <div className={`field${numberError ? " is-invalid" : ""}`}>
                      <label htmlFor="track-number">{t.orderNum}</label>
                      <input
                        id="track-number"
                        name="number"
                        value={number}
                        onChange={(event) => setNumber(event.target.value)}
                        placeholder={t.orderPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                        dir="ltr"
                        aria-invalid={numberError || undefined}
                        aria-describedby={numberError ? "track-number-err" : undefined}
                      />
                      {numberError && (
                        <small className="field-error" id="track-number-err">
                          {t.required}
                        </small>
                      )}
                    </div>
                    <div className={`field${phoneError ? " is-invalid" : ""}`}>
                      <label htmlFor="track-phone">{t.phone}</label>
                      <input
                        ref={phoneRef}
                        id="track-phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        placeholder={t.phonePlaceholder}
                        dir="ltr"
                        aria-invalid={phoneError || undefined}
                        aria-describedby={phoneError ? "track-phone-err" : undefined}
                      />
                      {phoneError ? (
                        <small className="field-error" id="track-phone-err">
                          {t.invalidPhone}
                        </small>
                      ) : (
                        <small className="field-help">{t.phoneHelp}</small>
                      )}
                    </div>
                  </div>
                  {error && (
                    <p className="form-alert" role="alert">
                      {error}
                    </p>
                  )}
                  <div className="track-actions">
                    <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !LIVE_ORDERING}>
                      <Search size={17} strokeWidth={2.4} />
                      {busy ? t.searching : t.lookup}
                    </button>
                    {!LIVE_ORDERING && wa && (
                      <a className="btn btn-ghost btn-lg" href={wa} target="_blank" rel="noreferrer">
                        <MessageCircle size={17} />
                        {t.whatsapp}
                      </a>
                    )}
                  </div>
                </div>
              </form>
              )}
              {found && <Receipt order={found} phone={normalisePhone(phone) || undefined} />}
            </>
          )}
        </div>

        <aside className="orders-side">
          {customer ? (
            <div className="side-card account-card">
              <h2>{t.myAccount}</h2>
              <p className="account-card-hello">{fill(t.accountGreeting, { name: customer.name })}</p>
              <dl className="auth-facts">
                <div>
                  <dt>{t.authEmail}</dt>
                  <dd dir="ltr">{customer.email}</dd>
                </div>
                {customer.phone && (
                  <div>
                    <dt>{t.phone}</dt>
                    <dd dir="ltr">{customer.phone}</dd>
                  </div>
                )}
              </dl>
              <button type="button" className="btn btn-ghost btn-block" onClick={() => void logout()}>
                <LogOut size={17} strokeWidth={2.2} />
                {t.signOut}
              </button>
            </div>
          ) : (
            <div className="side-card">
              <h2>{t.latest}</h2>
              {recentOrders.length ? (
                <>
                  <p>{t.recentOrdersHint}</p>
                  <ul className="recent-orders">
                    {recentOrders.map((n) => (
                      <li key={n}>
                        <button type="button" onClick={() => prefill(n)}>
                          <span>{n}</span>
                          <ArrowRight size={15} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="side-empty">{t.noOrders}</p>
              )}
            </div>
          )}
          <div className="side-card side-help">
            <h2>{t.kickerDelivery}</h2>
            <ul>
              <li>
                <Truck size={16} />
                {settings ? fill(t.deliveryFrom, { fee: money(settings.delivery_fee) }) : t.deliverySub}
              </li>
              {settings && freeDeliveryFrom(settings) > 0 && (
                <li>
                  <Check size={16} />
                  {fill(t.deliveryFreeFrom, { amount: money(freeDeliveryFrom(settings)) })}
                </li>
              )}
              <li>
                <Store size={16} />
                {t.pickupInfo}
              </li>
              <li>
                <Banknote size={16} />
                {t.codInfo}
              </li>
            </ul>
            {wa && (
              <a className="btn btn-primary btn-block" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={17} />
                {t.contactUs}
              </a>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
