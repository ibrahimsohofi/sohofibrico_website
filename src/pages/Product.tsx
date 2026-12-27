import { ArrowRight, Banknote, ChevronRight, Heart, MessageCircle, ShoppingBag, Store, Truck } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { Price, QtyStepper, SectionHead } from "../components/Primitives";
import { ProductGrid } from "../components/ProductCard";
import { Barcode, ProductVisual } from "../components/ProductVisual";
import { aisleStyle, aisleVars, productSpec, productSwatch } from "../lib/catalogUi";
import { useDocumentTitle, useShop } from "../lib/context";
import type { Dict, Lang } from "../lib/i18n";
import { DEFAULT_IMAGE, absoluteUrl, applyJsonLd, applySeo, clearJsonLd } from "../lib/seo";
import {
  API,
  LIVE_ORDERING,
  type Product,
  freeDeliveryFrom,
  imageUrl,
  isLowStock,
  lineLimit,
  money,
  normalize,
  reference,
  whatsappUrl,
} from "../lib/shop";
import { SHOP } from "../lib/shopInfo";

const COLOUR_WORD = /\b(NOIR|BLANC|ROUGE|BLEU|VERT|JAUNE|GRIS|MARRON|ORANGE|DORE|OR|ARGENT|CHROME|INOX|BEIGE)\w*/i;

/**
 * Product copy in the shopper's language, or a generated sentence when the
 * catalogue has no description (used for the meta description and JSON-LD).
 */
const productCopy = (
  p: Product,
  lang: Lang,
  t: Dict,
  fill: (text: string, values: Record<string, string | number>) => string,
) => {
  const own = ((lang === "ar" ? p.description_ar || p.description : p.description) || "").trim();
  if (own) return own;
  return fill(t.metaProductFallback, {
    name: lang === "ar" && p.name_ar ? p.name_ar : p.name,
    brand: p.brand || SHOP.brand,
    price: money(p.price),
  });
};

export function ProductPage() {
  const { t, fill, lang, productId, products, loading, catalogError, retryCatalog, productName, goCatalog, nav } =
    useShop();
  const product = useMemo(() => products.find((p) => p.id === productId), [products, productId]);
  const title = product
    ? fill(t.titleProduct, { name: productName(product) })
    : loading
      ? t.titleCatalog
      : t.titleNotFound;
  const description = product
    ? productCopy(product, lang, t, fill)
    : loading
      ? t.heroSub
      : t.notFoundText;
  useDocumentTitle(title, description);

  // schema.org Product for rich results, plus og:type "product" while a product
  // is shown; the JSON-LD block is removed as soon as the page is left.
  useEffect(() => {
    if (!product) return;
    const path = `/produit/${product.id}`;
    const image = imageUrl(product.image);
    applySeo({ title, description, path, image: image || DEFAULT_IMAGE, type: "product" });
    applyJsonLd("product-jsonld", {
      "@context": "https://schema.org",
      "@type": "Product",
      name: lang === "ar" && product.name_ar ? product.name_ar : product.name,
      description,
      sku: reference(product.id),
      ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
      ...(image ? { image: [image] } : {}),
      offers: {
        "@type": "Offer",
        priceCurrency: "MAD",
        price: product.price,
        availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        url: absoluteUrl(path),
      },
    });
    return () => clearJsonLd("product-jsonld");
  }, [product, lang, title, description]);

  if (loading) return <ProductSkeleton />;
  if (!product) {
    return (
      <div className="shell product-missing">
        <div className="empty-shelf">
          <div className="empty-label" aria-hidden="true">
            <span className="empty-label-band">
              <span>SB</span>
              <span>{productId ? reference(productId) : "—"}</span>
            </span>
            <b>404</b>
            <Barcode id={productId || 404} />
          </div>
          <h1>{catalogError ? t.catalogUnavailable : t.notFound}</h1>
          <p>{t.notFoundText}</p>
          <div className="empty-actions">
            {catalogError && (
              <button type="button" className="btn btn-ink" onClick={retryCatalog}>
                {t.retryCatalog}
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => goCatalog()}>
              {t.browse}
              <ArrowRight size={17} className="flip-rtl" />
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => nav("home")}>
              {t.backHome}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <ProductDetail p={product} />;
}

function ProductSkeleton() {
  return (
    <div className="shell product" aria-busy="true">
      <span className="skeleton line short crumbs-skeleton" />
      <div className="product-grid">
        <span className="skeleton product-frame is-skeleton" />
        <div className="product-info">
          <span className="skeleton line short" />
          <span className="skeleton line title-skeleton" />
          <span className="skeleton line half" />
          <span className="skeleton line price-skeleton" />
          <span className="skeleton line" />
        </div>
      </div>
    </div>
  );
}

type AlertState = { tone: "ok" | "warn"; text: string };

/**
 * Back-in-stock alert for out-of-stock products: an e-mail or a phone number is
 * enough. Needs the live API, so the static catalogue only shows the offline note.
 */
function StockAlert({ p }: { p: Product }) {
  const { t, lang } = useShop();
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<"email" | "phone" | "">("");
  const [status, setStatus] = useState<AlertState | null>(null);
  const offline = !LIVE_ORDERING;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || offline) return;
    const mail = email.trim();
    const tel = phone.trim();
    setInvalid("");
    if (!mail && !tel) {
      setStatus({ tone: "warn", text: t.stockAlertContactRequired });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(`${API}/api/shop/stock-alerts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ product_id: p.id, email: mail, phone: tel, language: lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 201 && data?.success) {
        if (data.alert?.in_stock) {
          setStatus({ tone: "ok", text: t.stockAlertInStock });
        } else {
          setStatus({ tone: "ok", text: t.stockAlertDone });
          setEmail("");
          setPhone("");
        }
        return;
      }
      if (data?.field === "email" || data?.field === "phone") setInvalid(data.field);
      const server = lang === "fr" && typeof data?.error === "string" ? data.error.trim() : "";
      setStatus({ tone: "warn", text: server || t.stockAlertFailed });
    } catch {
      setStatus({ tone: "warn", text: t.stockAlertFailed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stock-alert" aria-labelledby="stock-alert-title">
      <h2 id="stock-alert-title">{t.stockAlertTitle}</h2>
      <p className="stock-alert-text">{t.stockAlertText}</p>
      {offline ? (
        <p className="stock-alert-status is-warn">{t.stockAlertOffline}</p>
      ) : (
        <form className="stock-alert-form" onSubmit={submit} noValidate>
          <div className="field-row">
            <div className={`field${invalid === "email" ? " is-invalid" : ""}`}>
              <label htmlFor="stock-alert-email">{t.stockAlertEmail}</label>
              <input
                id="stock-alert-email"
                name="email"
                type="email"
                dir="ltr"
                inputMode="email"
                autoComplete="email"
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className={`field${invalid === "phone" ? " is-invalid" : ""}`}>
              <label htmlFor="stock-alert-phone">{t.stockAlertPhone}</label>
              <input
                id="stock-alert-phone"
                name="phone"
                type="tel"
                dir="ltr"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                disabled={busy}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
          </div>
          <div className="stock-alert-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t.stockAlertBusy : t.stockAlertSubmit}
            </button>
            {status && (
              <output className={`stock-alert-status is-${status.tone}`}>{status.text}</output>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function ProductDetail({ p }: { p: Product }) {
  const {
    t,
    fill,
    lang,
    products,
    settings,
    viewed,
    markViewed,
    addToCart,
    quantityOf,
    productName,
    categoryLabel,
    unitLabel,
    goCatalog,
    nav,
    isFavourite,
    toggleFavourite,
    notify,
  } = useShop();
  const [qty, setQty] = useState(1);
  useEffect(() => {
    markViewed(p.id);
  }, [p.id, markViewed]);

  const name = productName(p);
  const aisle = aisleStyle(p.category_id);
  const AisleIcon = aisle.icon;
  const limit = lineLimit(p, settings);
  const inCart = quantityOf(p.id);
  const remaining = Math.max(0, limit - inCart);
  const out = p.stock < 1;
  const low = isLowStock(p);
  const fav = isFavourite(p.id);
  const quantity = Math.min(qty, Math.max(1, remaining));
  const spec = productSpec(p.name);
  const swatch = productSwatch(p.name);
  const colourWord = swatch ? p.name.match(COLOUR_WORD)?.[0] || "" : "";
  const description = (lang === "ar" ? p.description_ar || p.description : p.description) || t.productInfo;
  const stockText = out ? t.unavailable : low ? fill(t.lowStock, { count: p.stock }) : t.available;
  const stockClass = out ? " out" : low ? " low" : "";

  // Same aisle first; products sharing the first word of the name ("ENDUIT …") rank highest.
  const related = useMemo(() => {
    const first = normalize(p.name).split(" ")[0] || "";
    return products
      .filter((x) => x.id !== p.id && x.category_id === p.category_id)
      .map((x) => ({ x, same: first.length > 2 && normalize(x.name).split(" ")[0] === first ? 1 : 0 }))
      .sort(
        (a, b) =>
          b.same - a.same ||
          Number(b.x.stock > 0) - Number(a.x.stock > 0) ||
          (b.x.sold || 0) - (a.x.sold || 0),
      )
      .slice(0, 8)
      .map((r) => r.x);
  }, [products, p]);

  const recent = useMemo(() => {
    const byId = new Map(products.map((x) => [x.id, x]));
    return viewed
      .filter((id) => id !== p.id)
      .map((id) => byId.get(id))
      .filter((x): x is Product => !!x)
      .slice(0, 4);
  }, [viewed, products, p.id]);

  const wa = whatsappUrl(fill(t.whatsappProduct, { name: p.name, price: money(p.price), ref: reference(p.id) }));
  const add = () => {
    if (addToCart(p, quantity) > 0) setQty(1);
  };
  const labels = { increase: t.increase, decrease: t.decrease, qty: t.qty };

  const specRows: { key: string; label: string; value: ReactNode }[] = [
    { key: "ref", label: t.reference, value: reference(p.id) },
    { key: "cat", label: t.category, value: categoryLabel(p.category_id) },
    ...(spec ? [{ key: "format", label: t.format, value: spec }] : []),
    ...(swatch
      ? [
          {
            key: "colour",
            label: t.colour,
            value: (
              <>
                <span className="spec-swatch" style={{ background: swatch }} />
                {colourWord}
              </>
            ),
          },
        ]
      : []),
    { key: "unit", label: t.unit, value: unitLabel(p.unit) },
    { key: "stock", label: t.availability, value: <span className={`spec-stock${stockClass}`}>{stockText}</span> },
  ];

  const cartNote =
    inCart > 0
      ? `${fill(t.inCartCount, { count: inCart })} ${remaining > 0 ? fill(t.remainingToAdd, { count: remaining }) : t.maxReached}`
      : fill(t.lineMax, { count: limit });

  return (
    <article className="product" style={aisleVars(p.category_id)}>
      <div className="shell">
        <nav className="crumbs" aria-label={t.mainNav}>
          <button type="button" onClick={() => nav("home")}>
            {t.home}
          </button>
          <ChevronRight size={12} className="flip-rtl" />
          <button type="button" onClick={() => goCatalog()}>
            {t.catalogue}
          </button>
          {p.category_id != null && (
            <>
              <ChevronRight size={12} className="flip-rtl" />
              <button type="button" onClick={() => goCatalog({ category: String(p.category_id) })}>
                {categoryLabel(p.category_id)}
              </button>
            </>
          )}
          <ChevronRight size={12} className="flip-rtl" />
          <span aria-current="page">{name}</span>
        </nav>

        <div className="product-grid">
          <div className="product-media">
            <div className={`product-frame${out ? " is-out" : ""}`}>
              <ProductVisual p={p} size="detail" />
              <span className="product-frame-ref">{reference(p.id)}</span>
            </div>
            <div className="product-media-strip" aria-hidden="true">
              <span>
                {aisle.code} · {String(p.id).padStart(6, "0")}
              </span>
              <Barcode id={p.id} />
            </div>
          </div>

          <div className="product-info">
            <button
              type="button"
              className="product-aisle"
              onClick={() => goCatalog({ category: String(p.category_id ?? "all") })}
            >
              <AisleIcon size={14} strokeWidth={2.4} />
              {aisle.code} · {categoryLabel(p.category_id)}
            </button>
            <h1 className="product-title">{name}</h1>
            <div className="product-ref-row">
              <span>
                {t.refShort} {reference(p.id)}
              </span>
              {spec && (
                <span>
                  {t.format} {spec}
                </span>
              )}
              <span>{unitLabel(p.unit)}</span>
            </div>

            <div className="product-price-row">
              <Price value={p.price} currency={t.currency} size="xl" />
              <span className="product-unit">/ {t.perUnit}</span>
            </div>
            <p className={`product-stock${stockClass}`}>
              <span className="dot" aria-hidden="true" />
              {stockText}
            </p>

            {out ? (
              <>
                <p className="product-out">{t.outOfStockHint}</p>
                <StockAlert p={p} />
              </>
            ) : (
              <>
                <div className="product-buy">
                  <QtyStepper value={quantity} max={Math.max(1, remaining)} onChange={setQty} labels={labels} />
                  <button
                    type="button"
                    className="btn btn-primary btn-lg product-add"
                    onClick={add}
                    disabled={remaining < 1}
                  >
                    <ShoppingBag size={18} strokeWidth={2.2} />
                    {t.add}
                  </button>
                </div>
                <p className="product-cartnote">{cartNote}</p>
              </>
            )}

            <button
              type="button"
              className={`btn btn-ghost product-fav${fav ? " is-on" : ""}`}
              aria-pressed={fav}
              onClick={() => {
                toggleFavourite(p.id);
                notify({ tone: "ok", title: fav ? t.wishlistRemoved : t.wishlistAdded, text: name });
              }}
            >
              <Heart size={18} strokeWidth={2.2} />
              {fav ? t.removeFavourite : t.addFavourite}
            </button>

            {wa && (
              <a className="btn btn-ghost btn-block product-wa" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={17} />
                {t.whatsappOrderHelp}
              </a>
            )}

            <ul className="product-perks">
              <li>
                <Truck size={18} strokeWidth={2} />
                <span>
                  {settings ? fill(t.deliveryFrom, { fee: money(settings.delivery_fee) }) : t.deliverySub}
                  {settings && freeDeliveryFrom(settings) > 0 && (
                    <small>{fill(t.deliveryFreeFrom, { amount: money(freeDeliveryFrom(settings)) })}</small>
                  )}
                </span>
              </li>
              {(!settings || settings.pickup_enabled) && (
                <li>
                  <Store size={18} strokeWidth={2} />
                  <span>{t.pickupInfo}</span>
                </li>
              )}
              <li>
                <Banknote size={18} strokeWidth={2} />
                <span>{t.codInfo}</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="product-details">
          <section aria-labelledby="spec-title">
            <h2 id="spec-title">{t.specSheet}</h2>
            <dl className="spec-table">
              {specRows.map((row) => (
                <div key={row.key}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="product-desc" aria-labelledby="desc-title">
            <h2 id="desc-title">{t.description}</h2>
            <p>{description}</p>
            <p className="product-desc-tag">{t.madeFor}</p>
          </section>
        </div>
      </div>

      {related.length > 0 && (
        <section className="section" aria-label={t.relatedTitle}>
          <div className="shell">
            <SectionHead
              kicker={t.kickerRelated}
              title={t.relatedTitle}
              action={
                <button
                  type="button"
                  className="link-arrow"
                  onClick={() => goCatalog({ category: String(p.category_id ?? "all") })}
                >
                  {t.seeAll}
                  <ArrowRight size={16} className="flip-rtl" />
                </button>
              }
            />
            <ProductGrid products={related} />
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="section" aria-label={t.recentTitle}>
          <div className="shell">
            <SectionHead kicker={t.kickerRecent} title={t.recentTitle} />
            <ProductGrid products={recent} />
          </div>
        </section>
      )}

      {!out && (
        <div className="buybar">
          <span className="buybar-name">
            <small>{name}</small>
            <Price value={p.price} currency={t.currency} size="sm" />
          </span>
          <button type="button" className="btn btn-primary" onClick={add} disabled={remaining < 1}>
            <ShoppingBag size={17} />
            {t.add}
          </button>
        </div>
      )}
    </article>
  );
}
