import { ArrowRight, ArrowUpRight, Banknote, Clock, MapPin, MessageCircle, PackageCheck, Store, Truck } from "lucide-react";
import { useMemo } from "react";
import { ProductCardSkeleton, ProductGrid } from "../components/ProductCard";
import { Kicker, Marquee, SectionHead, Stamp } from "../components/Primitives";
import { Barcode, ShelfLabel } from "../components/ProductVisual";
import { SearchBox } from "../components/SearchBox";
import { aisleStyle, aisleVars } from "../lib/catalogUi";
import { useDocumentTitle, useShop } from "../lib/context";
import { type Product, freeDeliveryFrom, integer, money, whatsappUrl } from "../lib/shop";
import { SHOP } from "../lib/shopInfo";

const FOUNDED = SHOP.founded;

export function HomePage() {
  const {
    t,
    fill,
    lang,
    products,
    categories,
    bestSellers,
    loading,
    catalogError,
    retryCatalog,
    goCatalog,
    settings,
    viewed,
    categoryName,
  } = useShop();
  useDocumentTitle(t.titleHome, t.heroSub);

  const aisles = useMemo(
    () => [...categories].filter((c) => c.count > 0).sort((a, b) => b.count - a.count),
    [categories],
  );
  const inStock = useMemo(() => products.filter((p) => p.stock > 0).length, [products]);
  const recent = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return viewed.map((id) => byId.get(id)).filter((p): p is Product => !!p).slice(0, 4);
  }, [viewed, products]);
  const years = new Date().getFullYear() - FOUNDED;
  const wa = whatsappUrl(t.whatsappIntro);
  const [line1, line2] = t.heroTitle.split("\n");

  const freeFrom = freeDeliveryFrom(settings);
  const marquee = [
    t.delivery,
    settings
      ? freeFrom > 0
        ? fill(t.deliveryFreeFrom, { amount: money(freeFrom) })
        : fill(t.deliveryFrom, { fee: money(settings.delivery_fee) })
      : t.deliveryInfo,
    t.secure,
    t.pickup,
    t.sinceYear,
    t.madeFor,
  ];

  return (
    <>
      {/* ---------- HERO ---------- */}
      <section className="hero">
        <div className="shell hero-grid">
          <div className="hero-copy">
            <div className="hero-tags">
              <Kicker tone="orange">{t.heroEyebrow}</Kicker>
              <span className="hero-est">{t.est}</span>
            </div>
            <h1 className="hero-title">
              <span className="hero-line">{line1}</span>
              <span className="hero-line hero-line-accent">{line2}</span>
            </h1>
            <p className="hero-sub">{t.heroSub}</p>
            <div className="hero-search">
              <p className="hero-search-label">{t.heroSearchLabel}</p>
              <SearchBox id="hero-search" variant="hero" placeholder={t.heroSearchPlaceholder} />
              <div className="hero-quick">
                <span>{t.popularSearches}</span>
                {t.quickSearches.map((q) => (
                  <button key={q} type="button" onClick={() => goCatalog({ query: q })}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <figure className="hero-figure">
            <div className="hero-photo">
              <img src="/hero-workshop.webp" alt={t.heroAlt} width={1568} height={882} {...{ fetchpriority: "high" }} />
            </div>
            <figcaption className="hero-caption">
              <span>{t.heroCaptionTag}</span>
              <b>{t.heroCaptionLine}</b>
            </figcaption>
            <div className="hero-ticket" aria-hidden="true">
              <span className="hero-ticket-band">
                RAYONS 01—{String(aisles.length || 8).padStart(2, "0")}
              </span>
              <b>{integer(products.length || 2697)}</b>
              <small>{t.heroStat}</small>
              <Barcode id={1998} />
            </div>
            <Stamp text={`${t.heroCaptionTag} ✱ ${t.trustAside} ✱ `} className="hero-stamp" />
          </figure>
        </div>

        <div className="shell">
          <dl className="hero-stats">
            <div>
              <dt>{t.statInStock}</dt>
              <dd>{loading ? "—" : integer(inStock)}</dd>
            </div>
            <div>
              <dt>{t.statCategories}</dt>
              <dd>{loading ? "—" : String(aisles.length).padStart(2, "0")}</dd>
            </div>
            <div>
              <dt>{t.statCod}</dt>
              <dd>100%</dd>
            </div>
            <div>
              <dt>{t.statYears}</dt>
              <dd>{years}</dd>
            </div>
          </dl>
        </div>
      </section>

      <Marquee items={marquee} className="band-marquee" />

      {/* ---------- AISLES ---------- */}
      <section className="section aisles-section" aria-labelledby="aisles-title">
        <div className="shell">
          <SectionHead
            index="01"
            kicker={t.indexLabel}
            title={t.collections}
            action={
              <button type="button" className="link-arrow" onClick={() => goCatalog()}>
                {t.seeAll}
                <ArrowRight size={16} className="flip-rtl" />
              </button>
            }
          />
          <p className="section-lede" id="aisles-title">
            {fill(t.aislesIntro, { count: integer(products.length || 0) })}
          </p>

          {catalogError && !products.length ? (
            <div className="state-box">
              <p>{t.catalogUnavailable}</p>
              <button type="button" className="btn btn-ink" onClick={retryCatalog}>
                {t.retryCatalog}
              </button>
            </div>
          ) : (
            <div className="aisle-grid">
              {(loading ? Array.from({ length: 8 }, () => null) : aisles).map((c, i) => {
                if (!c) {
                  // biome-ignore lint/suspicious/noArrayIndexKey: loading placeholders
                  return <span key={i} className="aisle-card is-skeleton skeleton" aria-hidden="true" />;
                }
                const a = aisleStyle(c.id);
                const Icon = a.icon;
                const description = lang === "ar" ? c.description_ar || c.description : c.description;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="aisle-card"
                    style={{ ...aisleVars(c.id), animationDelay: `${i * 50}ms` }}
                    onClick={() => goCatalog({ category: String(c.id) })}
                    aria-label={`${t.aisleOpen} — ${categoryName(c)}`}
                  >
                    <span className="aisle-card-band">
                      <b>{a.code}</b>
                      <span>
                        {t.category} {String(i + 1).padStart(2, "0")}
                      </span>
                    </span>
                    <span className="aisle-card-icon">
                      <Icon size={30} strokeWidth={1.8} />
                    </span>
                    <span className="aisle-card-name">{categoryName(c)}</span>
                    {description && <span className="aisle-card-desc">{description}</span>}
                    <span className="aisle-card-foot">
                      <span>
                        <b>{integer(c.count)}</b> {t.references}
                      </span>
                      <ArrowUpRight size={18} className="flip-rtl" />
                    </span>
                  </button>
                );
              })}
              {!loading && (
                <button type="button" className="aisle-card aisle-card-all" onClick={() => goCatalog()}>
                  <span className="aisle-card-band">
                    <b>ALL</b>
                    <span>{fill(t.categoriesCount, { count: aisles.length })}</span>
                  </span>
                  <span className="aisle-card-name">{t.allCategoriesTile}</span>
                  <span className="aisle-card-desc">{t.allProducts}</span>
                  <span className="aisle-card-foot">
                    <span>
                      <b>{integer(products.length)}</b> {t.references}
                    </span>
                    <ArrowRight size={20} className="flip-rtl" />
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ---------- BEST SELLERS ---------- */}
      <section className="section picks-section" aria-labelledby="picks-title">
        <div className="shell">
          <SectionHead
            index="02"
            kicker={t.kickerSelection}
            title={t.popular}
            action={
              <button type="button" className="link-arrow" onClick={() => goCatalog({ sort: "best" })}>
                {t.allProducts}
                <ArrowRight size={16} className="flip-rtl" />
              </button>
            }
          />
          <span id="picks-title" className="sr-only">
            {t.popular}
          </span>
          {loading ? (
            <div className="pgrid">
              {Array.from({ length: 8 }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: loading placeholders
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <ProductGrid products={bestSellers.slice(0, 8)} />
          )}
        </div>
      </section>

      {/* ---------- SERVICE ---------- */}
      <section className="service" aria-labelledby="service-title">
        <div className="shell">
          <SectionHead tone="light" index="03" kicker={t.kickerService} title={t.how} />
          <span id="service-title" className="sr-only">
            {t.how}
          </span>
          <ol className="steps">
            {t.steps.map((step, i) => (
              <li key={step} className="step">
                <span className="step-num">{String(i + 1).padStart(2, "0")}</span>
                <span className="step-label">
                  {t.stepLabel} {i + 1}/3
                </span>
                <h3>{step}</h3>
                <p>{t.stepsDetail[i]}</p>
              </li>
            ))}
          </ol>
          <ul className="facts">
            <li>
              <Truck size={22} strokeWidth={1.8} />
              <b>{t.delivery}</b>
              <span>{settings ? fill(t.deliveryFrom, { fee: money(settings.delivery_fee) }) : t.deliverySub}</span>
            </li>
            {(!settings || freeFrom > 0) && (
              <li>
                <PackageCheck size={22} strokeWidth={1.8} />
                <b>{t.free}</b>
                <span>{settings ? fill(t.freeFrom, { amount: money(freeFrom) }) : t.deliveryInfo}</span>
              </li>
            )}
            <li>
              <Store size={22} strokeWidth={1.8} />
              <b>{t.pickup}</b>
              <span>{t.pickupInfo}</span>
            </li>
            <li>
              <Banknote size={22} strokeWidth={1.8} />
              <b>{t.secure}</b>
              <span>{t.codInfo}</span>
            </li>
          </ul>
        </div>
      </section>

      {/* ---------- VISIT / PEGBOARD ---------- */}
      <section className="section visit-section" aria-labelledby="visit-title">
        <div className="shell visit-grid">
          <div className="visit-copy">
            <Kicker tone="orange">
              <span className="kicker-index">04</span>
              {t.visitKicker}
            </Kicker>
            <h2 id="visit-title">{t.visitTitle}</h2>
            <p>{t.visitText}</p>
            <ul className="visit-list">
              <li>
                <MapPin size={17} />
                <span>
                  <b>SOHOFI BRICO</b>
                  {t.locationLong}
                </span>
              </li>
              <li>
                <Clock size={17} />
                <span>
                  <b>{t.pickup}</b>
                  {t.pickupSub}
                </span>
              </li>
            </ul>
            <div className="visit-actions">
              <button type="button" className="btn btn-ink" onClick={() => goCatalog()}>
                {t.shopNow}
                <ArrowRight size={17} className="flip-rtl" />
              </button>
              {wa && (
                <a className="btn btn-ghost" href={wa} target="_blank" rel="noreferrer">
                  <MessageCircle size={17} />
                  {t.whatsapp}
                </a>
              )}
            </div>
          </div>
          <div className="pegboard" aria-hidden="true">
            {bestSellers.slice(0, 6).map((p, i) => (
              <div key={p.id} className={`peg peg-${i + 1}`}>
                <ShelfLabel p={p} size="card" />
              </div>
            ))}
            <span className="pegboard-tag">{t.madeFor}</span>
          </div>
        </div>
      </section>

      {/* ---------- RECENTLY VIEWED ---------- */}
      {recent.length > 0 && (
        <section className="section recent-section" aria-label={t.recentTitle}>
          <div className="shell">
            <SectionHead index="05" kicker={t.kickerRecent} title={t.recentTitle} />
            <ProductGrid products={recent} />
          </div>
        </section>
      )}
    </>
  );
}
