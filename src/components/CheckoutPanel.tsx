import { AlertTriangle, ArrowRight, Check, Clock, Store, Truck, UserRound, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { type CheckoutSession, useShop } from "../lib/context";
import type { Dict } from "../lib/i18n";
import {
  API,
  type CartLine,
  LIVE_ORDERING,
  STORAGE_KEYS,
  type ServerQuote,
  fill,
  isEmail,
  makeKey,
  money,
  normalisePhone,
  round2,
  store,
  stored,
  unstore,
} from "../lib/shop";
import { Dialog } from "./Dialog";
import { hrefOf, richFill } from "./InfoKit";
import { Kicker, Price } from "./Primitives";

type Method = "delivery" | "pickup";
type Fields = { name: string; phone: string; email: string; city: string; address: string; notes: string };
type FieldErrors = Partial<Record<keyof Fields, string>>;
const EMPTY: Fields = { name: "", phone: "", email: "", city: "", address: "", notes: "" };

/** Promo quote as the API prices it: `discount` and `total` are already in MAD. */
type PromoQuote = {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  discount: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
};
/** A promo code remembered together with the basket + method it was priced against. */
type AppliedPromo = PromoQuote & { method: Method; key: string };
type PromoOutcome =
  | { ok: true; promo: PromoQuote }
  | { ok: false; code: string; min_subtotal?: number };

/** Prices a promo code against the basket. Never throws: refusals become outcomes. */
async function validatePromo(
  code: string,
  items: { product_id: number; quantity: number }[],
  method: Method,
): Promise<PromoOutcome> {
  if (!API) return { ok: false, code: "OFFLINE" };
  try {
    const res = await fetch(`${API}/api/shop/promo/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, items, delivery_method: method }),
    });
    const data = await res.json().catch(() => ({}));
    const quote = data?.promo;
    if (res.ok && data?.success && quote && Number.isFinite(Number(quote.discount))) {
      return {
        ok: true,
        promo: {
          code: typeof quote.code === "string" && quote.code ? quote.code : code,
          kind: quote.kind === "fixed" ? "fixed" : "percent",
          value: Number(quote.value) || 0,
          discount: Number(quote.discount) || 0,
          subtotal: Number(quote.subtotal) || 0,
          delivery_fee: Number(quote.delivery_fee) || 0,
          total: Number(quote.total) || 0,
        },
      };
    }
    return {
      ok: false,
      code: typeof data?.code === "string" ? data.code : "",
      min_subtotal: typeof data?.min_subtotal === "number" ? data.min_subtotal : undefined,
    };
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}

/** Shopper-facing copy for a refused code. */
function promoFailure(outcome: { code: string; min_subtotal?: number }, t: Dict): string {
  if (outcome.code === "PROMO_EXPIRED") return t.promoExpired;
  if (outcome.code === "PROMO_USED_UP") return t.promoUsedUp;
  if (outcome.code === "PROMO_MIN_SUBTOTAL" || outcome.min_subtotal !== undefined) {
    return fill(t.promoMinSubtotal, { amount: money(outcome.min_subtotal ?? 0), currency: t.currency });
  }
  return t.promoInvalid;
}

/** Delivery estimate for the active language; the shop's own text wins over the default copy. */
function estimateText(
  settings: { delivery_estimate?: string; delivery_estimate_ar?: string } | undefined,
  lang: string,
  fallback: string,
) {
  const fr = settings?.delivery_estimate?.trim() || "";
  const ar = settings?.delivery_estimate_ar?.trim() || "";
  return (lang === "ar" ? ar || fr : fr) || fallback;
}

export function CheckoutPanel() {
  const { checkout, closeCheckout } = useShop();
  return (
    <Dialog open={!!checkout} onClose={closeCheckout} labelledBy="checkout-title" variant="drawer" className="checkout">
      {checkout && <CheckoutForm key={checkout.id} session={checkout} />}
    </Dialog>
  );
}

function CheckoutForm({ session }: { session: CheckoutSession }) {
  const {
    t,
    lang,
    cart,
    setCart,
    settings,
    subtotal,
    deliveryFee,
    closeCheckout,
    completeOrder,
    productName,
    setCartOpen,
    customer,
    authToken,
    expireSession,
  } = useShop();
  const [method, setMethod] = useState<Method>("delivery");
  // A signed-in shopper arrives with their contact details already filled in.
  const [fields, setFields] = useState<Fields>(() => ({
    ...EMPTY,
    name: customer?.name || "",
    email: customer?.email || "",
    phone: customer?.phone || "",
  }));
  /** Signed in: the account's name and e-mail are authoritative; only a missing phone is asked for. */
  const accountPhone = customer?.phone || "";
  const needsPhone = Boolean(customer) && !accountPhone;
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [orderError, setOrderError] = useState(session.error);
  const [reviewRequired, setReviewRequired] = useState(session.reviewRequired);
  const [reviewAccepted, setReviewAccepted] = useState(!session.reviewRequired);
  const [serverQuote, setServerQuote] = useState<ServerQuote | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  // The applied code carries the exact basket + method it was priced for, so a stale
  // quote never leaks a discount onto a basket it was not computed for.
  const [promo, setPromo] = useState<AppliedPromo | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const promoTicketRef = useRef(0);
  const attemptRef = useRef<{ signature: string; key: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const pickupEnabled = !!settings?.pickup_enabled;
  const fee = method === "pickup" ? 0 : deliveryFee;
  const activeQuote = serverQuote?.delivery_method === method ? serverQuote : null;
  // Serialised basket: a re-price only fires when the lines or quantities really moved.
  const cartKey = cart.map((line) => `${line.product.id}:${line.quantity}`).join("|");
  // Basket aggregated per product, in the shape the API quotes and validates against.
  const quoteItems = [
    ...cart
      .reduce((byId, line) => {
        const id = line.product.id;
        const current = byId.get(id);
        byId.set(id, {
          product_id: id,
          quantity: (current?.quantity || 0) + line.quantity,
          unit_price: round2(line.product.price),
        });
        return byId;
      }, new Map<number, { product_id: number; quantity: number; unit_price: number }>())
      .values(),
  ].sort((a, b) => a.product_id - b.product_id);
  const appliedPromo = promo && promo.method === method && promo.key === cartKey ? promo : null;
  // A code is on file but its numbers belong to a previous basket: wait for the re-price.
  const promoStale = Boolean(promo) && !appliedPromo;
  const shownSubtotal = appliedPromo?.subtotal ?? activeQuote?.subtotal ?? subtotal;
  const shownFee = appliedPromo?.delivery_fee ?? activeQuote?.delivery_fee ?? fee;
  const shownTotal = appliedPromo?.total ?? activeQuote?.total ?? round2(subtotal + fee);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  const errors: FieldErrors = {};
  if (customer) {
    // The account carries the name and e-mail; a phone on file covers the phone field too.
    if (needsPhone && !normalisePhone(fields.phone)) errors.phone = t.invalidPhone;
  } else {
    if (fields.name.trim().length < 2) errors.name = t.nameRequired;
    if (!normalisePhone(fields.phone)) errors.phone = t.invalidPhone;
    if (fields.email.trim() && !isEmail(fields.email.trim())) errors.email = t.invalidEmail;
  }
  if (method === "delivery") {
    if (fields.city.trim().length < 2) errors.city = t.cityRequired;
    if (fields.address.trim().length < 5) errors.address = t.addressTooShort;
  }
  const errorFor = (key: keyof Fields) => (showErrors ? errors[key] : undefined);
  const set = (key: keyof Fields) => (event: { target: { value: string } }) =>
    setFields((old) => ({ ...old, [key]: event.target.value }));

  const changeMethod = (next: Method) => {
    if (next === method) return;
    setMethod(next);
    if (serverQuote || reviewRequired) {
      setServerQuote(null);
      setReviewRequired(true);
      setReviewAccepted(false);
      setOrderError(t.quoteChanged);
    }
  };

  /** Applies the typed code; the API prices it, so a refusal never touches the totals. */
  async function applyPromo() {
    const code = promoInput.trim();
    if (!code || !LIVE_ORDERING || promoBusy) return;
    const ticket = promoTicketRef.current + 1;
    promoTicketRef.current = ticket;
    setPromoBusy(true);
    setPromoError("");
    const outcome = await validatePromo(
      code,
      quoteItems.map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
      method,
    );
    // A newer request (another code, a re-price, a removal) owns the state now.
    if (ticket !== promoTicketRef.current) return;
    setPromoBusy(false);
    if (!outcome.ok) {
      setPromo(null);
      setPromoError(promoFailure(outcome, t));
      return;
    }
    setPromo({ ...outcome.promo, method, key: cartKey });
    setPromoInput(outcome.promo.code);
    // The code re-prices the basket from the API's own numbers: an older quote is superseded,
    // and the discounted total is shown right here, so the review gate can stand down.
    setServerQuote(null);
    setReviewRequired(false);
    setReviewAccepted(true);
    setOrderError("");
  }

  // Enter in the promo field prices the code; it must never submit the whole order.
  const onPromoKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void applyPromo();
  };

  const removePromo = () => {
    promoTicketRef.current += 1;
    setPromo(null);
    setPromoBusy(false);
    setPromoError("");
    setPromoInput("");
  };

  // The basket or the delivery method moved under an applied code: re-price it, and drop the
  // code when the API refuses it. The request id makes out-of-order answers harmless and the
  // "still matches" guard keeps the effect from re-firing on its own result.
  useEffect(() => {
    if (!promo) return;
    if (promo.method === method && promo.key === cartKey) return;
    const ticket = promoTicketRef.current + 1;
    promoTicketRef.current = ticket;
    if (!cart.length) {
      // Nothing left to discount: forget the code without a scary message.
      setPromo(null);
      setPromoError("");
      return;
    }
    let alive = true;
    void (async () => {
      const outcome = await validatePromo(
        promo.code,
        cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
        method,
      );
      if (!alive || ticket !== promoTicketRef.current) return;
      if (!outcome.ok) {
        setPromo(null);
        setPromoError(promoFailure(outcome, t));
        return;
      }
      setPromo({ ...outcome.promo, method, key: cartKey });
      setPromoInput(outcome.promo.code);
      setPromoError("");
    })();
    return () => {
      alive = false;
    };
  }, [promo, method, cartKey, cart, t]);

  // Once a code is applied its server numbers replace every other quote; without one the last
  // QUOTE_CHANGED quote wins over the local estimate.
  const baseQuote = appliedPromo ? null : activeQuote;
  const expectedQuote = {
    delivery_method: method,
    items: baseQuote?.items?.length
      ? baseQuote.items.map(({ product_id, quantity, unit_price }) => ({ product_id, quantity, unit_price }))
      : quoteItems,
    subtotal: appliedPromo?.subtotal ?? baseQuote?.subtotal ?? subtotal,
    discount: appliedPromo?.discount ?? 0,
    delivery_fee: appliedPromo?.delivery_fee ?? baseQuote?.delivery_fee ?? round2(fee),
    total: appliedPromo?.total ?? baseQuote?.total ?? round2(subtotal + fee),
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (Object.keys(errors).length) {
      setShowErrors(true);
      const first = Object.keys(errors)[0];
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (reviewRequired && !reviewAccepted) {
      setOrderError(t.quoteConfirmationRequired);
      return;
    }
    if (promoStale) {
      // A code is being re-priced against the new basket: never order at the wrong total.
      setOrderError(t.promoApplying);
      return;
    }
    setOrderError("");
    setBusy(true);
    const promoCode = appliedPromo?.code ?? "";
    const payload = {
      idempotency_key: "",
      language: lang,
      ...(promoCode ? { promo_code: promoCode } : {}),
      // The API re-derives the identity from the bearer token; these are the same values
      // (or the phone typed in when the account has none on file).
      customer: {
        name: customer ? customer.name : fields.name.trim(),
        phone: customer ? normalisePhone(accountPhone) || normalisePhone(fields.phone) || fields.phone.trim() : normalisePhone(fields.phone) || fields.phone.trim(),
        email: customer ? customer.email : fields.email.trim(),
      },
      delivery: {
        method,
        city: method === "delivery" ? fields.city.trim() : "",
        address: method === "delivery" ? fields.address.trim() : "",
      },
      expected_quote: {
        delivery_method: expectedQuote.delivery_method,
        items: expectedQuote.items.map((item) => ({
          product_id: item.product_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
        })),
        subtotal: expectedQuote.subtotal,
        discount: expectedQuote.discount,
        delivery_fee: expectedQuote.delivery_fee,
        total: expectedQuote.total,
      },
      notes: fields.notes.trim(),
      items: cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
    };
    // Same customer + same basket => reuse the key so a retry never creates a duplicate order.
    // A different promo code prices a different order, so it gets its own key.
    const signature = JSON.stringify({
      language: payload.language,
      customer: payload.customer,
      delivery: payload.delivery,
      notes: payload.notes,
      items: payload.items,
      promo_code: promoCode,
    });
    let savedAttempt: { signature: string; key: string } | null = null;
    try {
      const parsed = JSON.parse(stored(STORAGE_KEYS.attempt) || "null");
      if (parsed && typeof parsed.signature === "string" && typeof parsed.key === "string") savedAttempt = parsed;
    } catch {
      savedAttempt = null;
    }
    const prior = [attemptRef.current, savedAttempt].find((attempt) => attempt?.signature === signature);
    const attempt = { signature, key: prior?.key || makeKey() };
    attemptRef.current = attempt;
    setStorageWarning(!store(STORAGE_KEYS.attempt, JSON.stringify(attempt)));

    try {
      if (!API) throw new Error(t.errNetwork);
      payload.idempotency_key = attempt.key;
      const res = await fetch(`${API}/api/shop/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.code === "SESSION_EXPIRED") {
        // Signed out elsewhere or password reset: drop the session, keep the form so a retry works as guest.
        expireSession();
        setOrderError(t.authSessionExpired);
        return;
      }
      if (res.status === 409 && data.code === "QUOTE_CHANGED" && data.quote?.items) {
        const quote = data.quote as ServerQuote;
        const quoted = new Map(quote.items.map((item) => [Number(item.product_id), item]));
        setCart((current: CartLine[]) =>
          current.map((line) => {
            const q = quoted.get(line.product.id);
            return q
              ? {
                  ...line,
                  product: { ...line.product, name: q.product_name || line.product.name, price: Number(q.unit_price) },
                }
              : line;
          }),
        );
        // The basket was re-priced by the API: the applied code belongs to the old quote and
        // has to be re-applied against the fresh one (its code stays in the field).
        promoTicketRef.current += 1;
        setPromo(null);
        setPromoBusy(false);
        setPromoError("");
        setServerQuote(quote);
        setReviewRequired(true);
        setReviewAccepted(false);
        setOrderError(t.quoteChanged);
        return;
      }
      if (!res.ok || !data.success) throw new Error(res.status === 409 ? t.stockError : data.error || t.errNetwork);
      attemptRef.current = null;
      unstore(STORAGE_KEYS.attempt);
      setStorageWarning(false);
      // Guest orders keep their phone for the receipt's cancel button; accounts use their session.
      completeOrder(data.order, customer ? undefined : (normalisePhone(payload.customer.phone) ?? undefined));
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof Fields, label: string, input: React.ReactNode, help?: string) => {
    const error = errorFor(key);
    return (
      <div className={`field${error ? " is-invalid" : ""}`}>
        <label htmlFor={`co-${key}`}>{label}</label>
        {input}
        {error ? (
          <small className="field-error" id={`co-${key}-err`}>
            {error}
          </small>
        ) : (
          help && <small className="field-help">{help}</small>
        )}
      </div>
    );
  };
  const inputProps = (key: keyof Fields) => ({
    id: `co-${key}`,
    name: key,
    value: fields[key],
    onChange: set(key),
    "aria-invalid": errorFor(key) ? true : undefined,
    "aria-describedby": errorFor(key) ? `co-${key}-err` : undefined,
  });

  return (
    <>
      <div className="panel-head">
        <div>
          <Kicker tone="orange">{t.kickerCheckout}</Kicker>
          <h2 id="checkout-title">{t.checkout}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={closeCheckout} aria-label={t.close}>
          <X size={20} />
        </button>
      </div>

      <form ref={formRef} id="checkout-form" className="panel-scroll checkout-form" onSubmit={submit} noValidate>
        <p className="checkout-intro">
          <Check size={15} strokeWidth={3} />
          {t.policy}
        </p>

        <fieldset className="co-step">
          <legend>
            <span>01</span>
            {t.customer}
          </legend>
          {customer ? (
            <>
              <div className="co-account">
                <span className="co-account-icon">
                  <UserRound size={18} strokeWidth={2.2} />
                </span>
                <div className="co-account-text">
                  <b>{customer.name}</b>
                  <small dir="ltr">{customer.email}</small>
                  <small className="co-account-hint">{t.coAccountHint}</small>
                </div>
              </div>
              {needsPhone &&
                field(
                  "phone",
                  `${t.phone} *`,
                  <input
                    {...inputProps("phone")}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder={t.phonePlaceholder}
                    dir="ltr"
                  />,
                  t.phoneHelp,
                )}
            </>
          ) : (
            <>
              {field("name", `${t.fullName} *`, <input {...inputProps("name")} autoComplete="name" data-autofocus />)}
              <div className="field-row">
                {field(
                  "phone",
                  `${t.phone} *`,
                  <input
                    {...inputProps("phone")}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder={t.phonePlaceholder}
                    dir="ltr"
                  />,
                  t.phoneHelp,
                )}
                {field("email", t.email, <input {...inputProps("email")} type="email" autoComplete="email" dir="ltr" />)}
              </div>
            </>
          )}
        </fieldset>

        <fieldset className="co-step">
          <legend>
            <span>02</span>
            {t.deliveryMode}
          </legend>
          <div className="method-grid" role="radiogroup">
            <label className={`method${method === "delivery" ? " is-on" : ""}`}>
              <input
                type="radio"
                name="method"
                value="delivery"
                checked={method === "delivery"}
                onChange={() => changeMethod("delivery")}
              />
              <Truck size={20} strokeWidth={2} />
              <b>{t.homeDelivery}</b>
              <small>{deliveryFee === 0 ? t.free : `${money(deliveryFee)} ${t.currency}`}</small>
            </label>
            {pickupEnabled && (
              <label className={`method${method === "pickup" ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name="method"
                  value="pickup"
                  checked={method === "pickup"}
                  onChange={() => changeMethod("pickup")}
                />
                <Store size={20} strokeWidth={2} />
                <b>{t.storePickup}</b>
                <small>{t.pickupFree}</small>
              </label>
            )}
          </div>
          {method === "delivery" ? (
            <>
              {field(
                "city",
                `${t.city} *`,
                <input {...inputProps("city")} autoComplete="address-level2" placeholder={t.cityPlaceholder} />,
              )}
              {field(
                "address",
                `${t.address} *`,
                <textarea {...inputProps("address")} rows={2} autoComplete="street-address" placeholder={t.addressPlaceholder} />,
              )}
            </>
          ) : (
            <p className="method-note">{t.pickupInfo}</p>
          )}
          {field("notes", t.notes, <textarea {...inputProps("notes")} rows={2} />)}
        </fieldset>

        <fieldset className="co-step">
          <legend>
            <span>03</span>
            {t.summary}
            <em>
              {itemCount} {t.items}
            </em>
          </legend>
          <ul className="co-lines">
            {cart.map((line) => (
              <li key={line.product.id}>
                <span className="co-qty">{line.quantity}×</span>
                <span className="co-name">{productName(line.product)}</span>
                <b>{money(round2(line.product.price * line.quantity))}</b>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="link-quiet"
            onClick={() => {
              closeCheckout();
              setCartOpen(true);
            }}
          >
            {t.editCart}
          </button>
          {LIVE_ORDERING ? (
            <div className="promo">
              {appliedPromo ? (
                <output className="promo-applied">
                  <Check size={15} strokeWidth={3} />
                  <span>
                    {fill(t.promoApplied, {
                      code: appliedPromo.code,
                      amount: money(appliedPromo.discount),
                      currency: t.currency,
                    })}
                  </span>
                  <button type="button" className="link-quiet promo-remove" onClick={removePromo}>
                    {t.promoRemove}
                  </button>
                </output>
              ) : (
                <>
                  <label htmlFor="co-promo">{t.promoCodeLabel}</label>
                  <div className="promo-row">
                    <input
                      id="co-promo"
                      name="promo"
                      className="promo-input"
                      value={promoInput}
                      onChange={(event) => setPromoInput(event.target.value)}
                      onKeyDown={onPromoKey}
                      placeholder={t.promoCodePlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                      dir="ltr"
                      disabled={promoBusy}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost promo-apply"
                      onClick={() => void applyPromo()}
                      disabled={promoBusy || !promoInput.trim()}
                    >
                      {promoBusy ? t.promoApplying : t.promoApply}
                    </button>
                  </div>
                </>
              )}
              {promoError && (
                <p className="promo-error" role="alert">
                  {promoError}
                </p>
              )}
            </div>
          ) : (
            <p className="promo-offline">{t.promoOffline}</p>
          )}
        </fieldset>

        {storageWarning && (
          <output className="form-alert is-soft">{t.storageWarning}</output>
        )}
        {reviewRequired && (
          <div className="quote-review" aria-live="polite">
            <AlertTriangle size={17} />
            <div>
              <p>{t.cartUpdatedReview}</p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewAccepted}
                  onChange={(event) => setReviewAccepted(event.target.checked)}
                />
                <span>{t.confirmUpdatedTotal}</span>
              </label>
            </div>
          </div>
        )}
        {orderError && (
          <p className="form-alert" role="alert">
            {orderError}
          </p>
        )}
      </form>

      <div className="panel-foot checkout-foot">
        {method === "delivery" && (
          <p className="delivery-estimate">
            <Clock size={15} strokeWidth={2.2} />
            <span className="delivery-estimate-label">{t.deliveryEstimate}</span>
            <b>{estimateText(settings, lang, t.deliveryEstimateDefault)}</b>
          </p>
        )}
        <dl className="totals">
          <div>
            <dt>{t.subtotal}</dt>
            <dd>
              {money(shownSubtotal)} {t.currency}
            </dd>
          </div>
          {appliedPromo && appliedPromo.discount > 0 && (
            <div>
              <dt>{fill(t.promoLine, { code: appliedPromo.code })}</dt>
              <dd className="is-discount">
                −{money(appliedPromo.discount)} {t.currency}
              </dd>
            </div>
          )}
          <div>
            <dt>{t.deliveryFee}</dt>
            <dd className={shownFee === 0 ? "is-free" : ""}>
              {shownFee === 0 ? t.free : `${money(shownFee)} ${t.currency}`}
            </dd>
          </div>
          <div className="totals-grand">
            <dt>{t.total}</dt>
            <dd>
              <Price value={shownTotal} currency={t.currency} size="lg" />
            </dd>
          </div>
        </dl>
        {/* New tab on purpose: navigating here would close the panel and lose the typed form. */}
        <p className="checkout-consent">
          {richFill(t.consent, {
            terms: (
              <a className="info-link" href={hrefOf("terms")} target="_blank" rel="noreferrer">
                {t.consentTerms}
              </a>
            ),
            privacy: (
              <a className="info-link" href={hrefOf("privacy")} target="_blank" rel="noreferrer">
                {t.consentPrivacy}
              </a>
            ),
          })}
        </p>
        <button
          type="submit"
          form="checkout-form"
          className="btn btn-primary btn-block btn-lg"
          disabled={busy || !cart.length || promoStale || (reviewRequired && !reviewAccepted)}
        >
          {busy ? t.placing : t.placeOrder}
          <ArrowRight size={18} className="flip-rtl" />
        </button>
      </div>
    </>
  );
}
