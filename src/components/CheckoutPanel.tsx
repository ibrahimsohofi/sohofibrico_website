import { AlertTriangle, ArrowRight, Check, Store, Truck, UserRound, X } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { type CheckoutSession, useShop } from "../lib/context";
import {
  API,
  type CartLine,
  STORAGE_KEYS,
  type ServerQuote,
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
  const attemptRef = useRef<{ signature: string; key: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const pickupEnabled = !!settings?.pickup_enabled;
  const fee = method === "pickup" ? 0 : deliveryFee;
  const activeQuote = serverQuote?.delivery_method === method ? serverQuote : null;
  const shownSubtotal = activeQuote?.subtotal ?? subtotal;
  const shownFee = activeQuote?.delivery_fee ?? fee;
  const shownTotal = activeQuote?.total ?? round2(subtotal + fee);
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

  const expectedQuote = activeQuote || {
    delivery_method: method,
    items: [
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
    ].sort((a, b) => a.product_id - b.product_id),
    subtotal,
    delivery_fee: round2(fee),
    total: round2(subtotal + fee),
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
    setOrderError("");
    setBusy(true);
    const payload = {
      idempotency_key: "",
      language: lang,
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
        delivery_fee: expectedQuote.delivery_fee,
        total: expectedQuote.total,
      },
      notes: fields.notes.trim(),
      items: cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
    };
    // Same customer + same basket => reuse the key so a retry never creates a duplicate order.
    const signature = JSON.stringify({
      language: payload.language,
      customer: payload.customer,
      delivery: payload.delivery,
      notes: payload.notes,
      items: payload.items,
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
        <dl className="totals">
          <div>
            <dt>{t.subtotal}</dt>
            <dd>
              {money(shownSubtotal)} {t.currency}
            </dd>
          </div>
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
          disabled={busy || !cart.length || (reviewRequired && !reviewAccepted)}
        >
          {busy ? t.placing : t.placeOrder}
          <ArrowRight size={18} className="flip-rtl" />
        </button>
      </div>
    </>
  );
}
