import { ArrowRight, ClipboardList, MessageCircle, ShoppingBag, Store, Truck } from "lucide-react";
import { useMemo } from "react";
import { HelpIndex, InfoHead, Rich, ViewLink, pageMeta, plainText, useInfoVars } from "../components/InfoKit";
import { Kicker, Stamp } from "../components/Primitives";
import { Barcode } from "../components/ProductVisual";
import { ABOUT } from "../lib/content";
import { useDocumentTitle, useShop } from "../lib/context";
import { integer, whatsappUrl } from "../lib/shop";
import { SHOP } from "../lib/shopInfo";

const pad = (n: number) => String(n).padStart(2, "0");
const SERVICE_ICONS = [ShoppingBag, Truck, Store, ClipboardList];

/**
 * À propos: story, four commitments, what the counter does for you, and a
 * call to action. Numbers come from the live catalogue (references, aisles)
 * and from `shopInfo` (founding year), so nothing is invented here.
 */
export function AboutPage() {
  const { t, lang, products, categories, goCatalog } = useShop();
  const info = pageMeta(t).about;
  const copy = ABOUT[lang];
  const vars = useInfoVars();
  useDocumentTitle(info.docTitle, plainText(copy.lede, vars));
  const wa = whatsappUrl(t.composedIntro);

  const loaded = products.length > 0;
  const inStock = useMemo(() => products.filter((p) => p.stock > 0).length, [products]);
  const aisles = useMemo(() => categories.filter((c) => c.count > 0).length, [categories]);
  const stats = [
    { value: loaded ? integer(inStock) : "…", label: t.statInStock },
    { value: loaded ? String(aisles) : "…", label: t.statCategories },
    { value: vars.years ?? "…", label: t.statYears },
    { value: "100%", label: t.statCod },
  ];

  return (
    <section className="info-page about-page" style={{ "--aisle": info.color } as React.CSSProperties}>
      <InfoHead
        view="about"
        kicker={copy.kicker}
        title={<Rich text={copy.title} />}
        lede={<Rich text={copy.lede} />}
        aside={
          <div className="about-plate" aria-hidden="true">
            <span className="about-plate-band">
              <span>EST.</span>
              <span>{SHOP.city.fr.toUpperCase()}</span>
            </span>
            <b>{SHOP.founded}</b>
            <Barcode id={SHOP.founded} />
            <Stamp text={`${SHOP.brand} ✱ ${t.sinceYear} ✱ `} className="about-plate-stamp" />
          </div>
        }
      />

      {/* ---------- key figures ---------- */}
      <div className="shell">
        <dl className="about-stats">
          {stats.map((stat, i) => (
            <div key={stat.label} style={{ "--i": i } as React.CSSProperties}>
              <dt>{stat.label}</dt>
              <dd dir="ltr">{stat.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* ---------- story ---------- */}
      <section className="shell about-story" aria-labelledby="about-story-title">
        <div className="about-story-head">
          <Kicker tone="orange">
            <span className="kicker-index">01</span>
            {copy.storyKicker}
          </Kicker>
          <h2 id="about-story-title">{copy.storyTitle}</h2>
          <figure className="about-photo">
            <img src="/hero-workshop.webp" alt="" loading="lazy" decoding="async" />
            <figcaption>
              <span>{SHOP.brand}</span>
              <span>
                {SHOP.city[lang]} · {SHOP.founded}
              </span>
            </figcaption>
          </figure>
        </div>
        <div className="about-story-body">
          {copy.story.map((paragraph, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static copy, never reordered
            <p key={i} className={i === 0 ? "is-lead" : undefined}>
              <Rich text={paragraph} />
            </p>
          ))}
          <p className="about-sign" aria-hidden="true">
            <span>— {SHOP.brand}</span>
            <span dir="ltr">
              {SHOP.founded} → {new Date().getFullYear()}
            </span>
          </p>
        </div>
      </section>

      {/* ---------- commitments ---------- */}
      <section className="shell about-values" aria-labelledby="about-values-title">
        <header className="about-section-head">
          <Kicker tone="orange">
            <span className="kicker-index">02</span>
            {copy.valuesKicker}
          </Kicker>
          <h2 id="about-values-title">{copy.valuesTitle}</h2>
        </header>
        <ol className="value-grid">
          {copy.values.map((value, i) => (
            <li key={value.title} className="value-card" style={{ "--i": i } as React.CSSProperties}>
              <span className="value-num" aria-hidden="true">
                {pad(i + 1)}
              </span>
              <b>{value.title}</b>
              <p>{value.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------- services band ---------- */}
      <section className="about-service" aria-labelledby="about-service-title">
        <div className="shell">
          <header className="about-section-head is-light">
            <Kicker tone="light">
              <span className="kicker-index">03</span>
              {copy.serviceKicker}
            </Kicker>
            <h2 id="about-service-title">{copy.serviceTitle}</h2>
          </header>
          <ul className="service-list">
            {copy.services.map((service, i) => {
              const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
              return (
                <li key={service.title}>
                  <span className="service-icon">
                    <Icon size={22} strokeWidth={2} />
                  </span>
                  <span className="service-code" aria-hidden="true">
                    SRV-{pad(i + 1)}
                  </span>
                  <b>{service.title}</b>
                  <p>
                    <Rich text={service.text} />
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ---------- call to action ---------- */}
      <div className="shell">
        <aside className="about-cta">
          <div>
            <h2>{copy.ctaTitle}</h2>
            <p>{copy.ctaText}</p>
          </div>
          <div className="about-cta-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => goCatalog()}>
              {t.browse}
              <ArrowRight size={18} className="flip-rtl" />
            </button>
            <ViewLink to="contact" className="btn btn-ghost btn-lg">
              {t.contactUs}
            </ViewLink>
            {wa && (
              <a className="btn btn-ghost btn-lg" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={18} />
                {t.whatsapp}
              </a>
            )}
          </div>
        </aside>
      </div>

      <HelpIndex current="about" />
    </section>
  );
}
