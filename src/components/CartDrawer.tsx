import { ArrowRight, Banknote, Clock, MessageCircle, ShoppingBag, Trash2, Truck, X } from "lucide-react";
import { aisleVars } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import {
  LIVE_ORDERING,
  freeDeliveryFrom,
  lineLimit,
  money,
  reference,
  round2,
  whatsappUrl,
} from "../lib/shop";
import { Dialog } from "./Dialog";
import { Kicker, Price, QtyStepper } from "./Primitives";
import { ProductVisual } from "./ProductVisual";

/** Delivery estimate text: the shop's own copy for the active language, else the default line. */
const estimateText = (
  settings: { delivery_estimate?: string; delivery_estimate_ar?: string } | undefined,
  lang: string,
  fallback: string,
) => {
  const fr = settings?.delivery_estimate?.trim() || "";
  const ar = settings?.delivery_estimate_ar?.trim() || "";
  return (lang === "ar" ? ar || fr : fr) || fallback;
};

export function CartDrawer() {
  const {
    t,
    fill,
    lang,
    cart,
    setCart,
    cartOpen,
    setCartOpen,
    count,
    subtotal,
    deliveryFee,
    settings,
    setLine,
    productName,
    categoryLabel,
    unitLabel,
    nav,
    goCatalog,
    startCheckout,
    checkoutBusy,
    cartError,
  } = useShop();
  const close = () => setCartOpen(false);
  const total = round2(subtotal + deliveryFee);
  // 0 means the shop never offers free delivery (same rule as the API): no meter, no "offerte" copy.
  const freeFrom = freeDeliveryFrom(settings);
  const progress = freeFrom > 0 ? Math.min(1, subtotal / freeFrom) : 0;
  const left = round2(Math.max(0, freeFrom - subtotal));
  const stepperLabels = { increase: t.increase, decrease: t.decrease, qty: t.qty };

  const waMessage = [
    t.whatsappIntro,
    ...cart.map(
      (line) =>
        `• ${line.quantity} × ${line.product.name} (${reference(line.product.id)}) — ${money(round2(line.product.price * line.quantity))} DH`,
    ),
    fill(t.whatsappTotal, { total: money(total) }),
  ].join("\n");
  const wa = whatsappUrl(waMessage);

  return (
    <Dialog open={cartOpen} onClose={close} labelledBy="cart-title" variant="drawer" className="cart">
      <div className="panel-head">
        <div>
          <Kicker tone="orange">{t.kickerCart}</Kicker>
          <h2 id="cart-title">
            {t.cart}
            <sup>{String(count).padStart(2, "0")}</sup>
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={close} aria-label={t.close} data-autofocus>
          <X size={20} />
        </button>
      </div>

      {cart.length === 0 ? (
        <div className="panel-scroll cart-empty">
          <span className="cart-empty-icon">
            <ShoppingBag size={30} strokeWidth={1.8} />
          </span>
          <h3>{t.emptyCart}</h3>
          <p>{t.emptyCartHint}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              close();
              goCatalog();
            }}
          >
            {t.browse}
            <ArrowRight size={17} className="flip-rtl" />
          </button>
        </div>
      ) : (
        <>
          {settings && freeFrom > 0 && (
            <div className={`ship-meter${progress >= 1 ? " is-done" : ""}`}>
              <div className="ship-meter-text">
                <Truck size={15} strokeWidth={2.2} />
                <span>
                  {progress >= 1 ? t.freeDeliveryReached : fill(t.freeDeliveryLeft, { amount: money(left) })}
                </span>
              </div>
              {/* Decorative: the line above already states the remaining amount. */}
              <div className="ship-meter-bar" aria-hidden="true">
                <span className="ship-meter-fill" style={{ inlineSize: `${progress * 100}%` }} />
              </div>
            </div>
          )}

          <ul className="panel-scroll cart-lines">
            {cart.map((line) => {
              const p = line.product;
              const open = () => {
                close();
                nav("product", p.id);
              };
              return (
                <li className="cart-line" key={p.id} style={aisleVars(p.category_id)}>
                  <button type="button" className="cart-line-thumb" onClick={open} aria-label={productName(p)}>
                    <ProductVisual p={p} size="thumb" />
                  </button>
                  <div className="cart-line-main">
                    <span className="cart-line-meta">
                      <span className="cart-line-dot" aria-hidden="true" />
                      {categoryLabel(p.category_id)} · {reference(p.id)}
                    </span>
                    <button type="button" className="cart-line-name" onClick={open}>
                      {productName(p)}
                    </button>
                    <span className="cart-line-unit">
                      {money(p.price)} {t.currency} · {unitLabel(p.unit)}
                    </span>
                    <div className="cart-line-row">
                      <QtyStepper
                        size="sm"
                        value={line.quantity}
                        max={lineLimit(p, settings)}
                        onChange={(n) => setLine(p.id, n)}
                        labels={stepperLabels}
                      />
                      <button type="button" className="cart-line-remove" onClick={() => setLine(p.id, 0)}>
                        <Trash2 size={13} />
                        {t.remove}
                      </button>
                    </div>
                  </div>
                  <Price value={round2(p.price * line.quantity)} currency={t.currency} size="sm" />
                </li>
              );
            })}
            <li className="cart-clear-row">
              <button type="button" className="link-quiet" onClick={() => setCart([])}>
                {t.clear}
              </button>
            </li>
          </ul>

          <div className="panel-foot cart-foot">
            <p className="delivery-estimate">
              <Clock size={15} strokeWidth={2.2} />
              <span className="delivery-estimate-label">{t.deliveryEstimate}</span>
              <b>{estimateText(settings, lang, t.deliveryEstimateDefault)}</b>
            </p>
            <dl className="totals">
              <div>
                <dt>{t.subtotal}</dt>
                <dd>
                  {money(subtotal)} {t.currency}
                </dd>
              </div>
              <div>
                <dt>{t.deliveryFee}</dt>
                <dd className={deliveryFee === 0 ? "is-free" : ""}>
                  {deliveryFee === 0 ? t.free : `${money(deliveryFee)} ${t.currency}`}
                </dd>
              </div>
              <div className="totals-grand">
                <dt>{t.total}</dt>
                <dd>
                  <Price value={total} currency={t.currency} size="lg" />
                </dd>
              </div>
            </dl>

            {LIVE_ORDERING ? (
              <>
                {cartError && (
                  <p className="form-alert" role="alert">
                    {cartError}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-block btn-lg"
                  onClick={startCheckout}
                  disabled={checkoutBusy}
                >
                  {checkoutBusy ? t.refreshing : t.checkout}
                  <ArrowRight size={18} className="flip-rtl" />
                </button>
              </>
            ) : (
              <div className="offline-note">
                <b>{t.offlineTitle}</b>
                <p>{t.offlineText}</p>
                {wa && (
                  <a className="btn btn-primary btn-block btn-lg" href={wa} target="_blank" rel="noreferrer">
                    <MessageCircle size={18} />
                    {t.orderWhatsapp}
                  </a>
                )}
              </div>
            )}
            <p className="cod-line">
              <Banknote size={15} />
              {t.codInfo}
            </p>
          </div>
        </>
      )}
    </Dialog>
  );
}
