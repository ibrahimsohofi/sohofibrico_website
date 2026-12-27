import { ArrowRight, ChevronDown, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Dialog } from "../components/Dialog";
import { Kicker } from "../components/Primitives";
import { ProductCardSkeleton, ProductGrid } from "../components/ProductCard";
import { Barcode } from "../components/ProductVisual";
import { aisleStyle, aisleVars } from "../lib/catalogUi";
import { type Sort, filtersToSearch, nameIn, useDocumentTitle, useShop } from "../lib/context";
import { priceScale, searchProducts } from "../lib/search";
import { integer, money } from "../lib/shop";

const PAGE = 24;
/** Slider runs 0..RANGE; prices follow a square curve so cheap items get fine control. */
const RANGE = 1000;

type PriceScale = { ceiling: number; toPrice: (pos: number) => number; toPos: (price: number) => number };

function usePriceScale(max: number): PriceScale {
  return useMemo(() => {
    const { ceiling } = priceScale(max || 100);
    const toPrice = (pos: number) => {
      const raw = ceiling * (pos / RANGE) ** 2;
      const step = raw < 50 ? 1 : raw < 200 ? 5 : raw < 1000 ? 10 : 50;
      return Math.max(1, Math.round(raw / step) * step);
    };
    const toPos = (price: number) => Math.min(RANGE, Math.round(Math.sqrt(price / ceiling) * RANGE));
    return { ceiling, toPrice, toPos };
  }, [max]);
}

type PanelProps = {
  idPrefix: string;
  counts: Map<string, number>;
  scopedTotal: number;
  inStockCount: number;
  scale: PriceScale;
};

function FilterPanel({ idPrefix, counts, scopedTotal, inStockCount, scale }: PanelProps) {
  const { t, fill, categories, categoryName, filters, setFilters, resetFilters } = useShop();
  const aisles = useMemo(() => [...categories].filter((c) => c.count > 0).sort((a, b) => b.count - a.count), [categories]);
  const pos = filters.maxPrice === null ? RANGE : scale.toPos(filters.maxPrice);
  const rangeId = `${idPrefix}-price`;
  const stockId = `${idPrefix}-stock`;

  return (
    <div className="filter-panel">
      <div className="filter-group">
        <h3 className="filter-title">
          <span>{t.category}</span>
          <small>{fill(t.categoriesCount, { count: aisles.length })}</small>
        </h3>
        <ul className="filter-aisles">
          <li>
            <button
              type="button"
              className={`filter-aisle${filters.category === "all" ? " is-on" : ""}`}
              aria-pressed={filters.category === "all"}
              onClick={() => setFilters({ category: "all" })}
            >
              <span className="filter-aisle-code">ALL</span>
              <span className="filter-aisle-name">{t.all}</span>
              <small>{integer(scopedTotal)}</small>
            </button>
          </li>
          {aisles.map((c) => {
            const n = counts.get(String(c.id)) || 0;
            const on = filters.category === String(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  style={aisleVars(c.id)}
                  className={`filter-aisle${on ? " is-on" : ""}${n === 0 ? " is-empty" : ""}`}
                  aria-pressed={on}
                  onClick={() => setFilters({ category: on ? "all" : String(c.id) })}
                >
                  <span className="filter-aisle-code">{aisleStyle(c.id).code}</span>
                  <span className="filter-aisle-name">{categoryName(c)}</span>
                  <small>{integer(n)}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="filter-group">
        <h3 className="filter-title">
          <label htmlFor={rangeId}>{t.price}</label>
          <output htmlFor={rangeId}>
            {filters.maxPrice === null ? t.anyPrice : fill(t.upTo, { price: money(filters.maxPrice) })}
          </output>
        </h3>
        <input
          id={rangeId}
          type="range"
          className="range"
          min={0}
          max={RANGE}
          step={1}
          value={pos}
          style={{ "--fill": `${(pos / RANGE) * 100}%` } as React.CSSProperties}
          aria-valuetext={filters.maxPrice === null ? t.anyPrice : fill(t.upTo, { price: money(filters.maxPrice) })}
          onChange={(event) => {
            const next = Number(event.target.value);
            setFilters({ maxPrice: next >= RANGE ? null : scale.toPrice(next) });
          }}
        />
        <div className="range-scale" aria-hidden="true">
          <span>1 {t.currency}</span>
          <span>
            {money(scale.toPrice(RANGE / 2))} {t.currency}
          </span>
          <span>
            {money(scale.ceiling)} {t.currency}
          </span>
        </div>
      </div>

      <div className="filter-group">
        <label className="toggle" htmlFor={stockId}>
          <input
            id={stockId}
            type="checkbox"
            checked={filters.inStock}
            onChange={(event) => setFilters({ inStock: event.target.checked })}
          />
          <span className="toggle-track" aria-hidden="true">
            <span className="toggle-knob" />
          </span>
          <span className="toggle-label">{t.inStock}</span>
          <small>{integer(inStockCount)}</small>
        </label>
      </div>

      <button type="button" className="link-quiet filter-reset" onClick={resetFilters}>
        {t.reset}
      </button>
    </div>
  );
}

export function CatalogPage() {
  const {
    t,
    fill,
    lang,
    products,
    filters,
    setFilters,
    resetFilters,
    goCatalog,
    nav,
    searchIndex,
    loading,
    catalogError,
    retryCatalog,
    categoryName,
    getCategory,
  } = useShop();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  // Head metadata: the active aisle's own copy, else the catalogue baseline.
  const activeCat = filters.category !== "all" ? getCategory(Number(filters.category)) : undefined;
  const categoryLede = activeCat
    ? (lang === "ar" ? activeCat.description_ar || activeCat.description : activeCat.description) || ""
    : "";
  useDocumentTitle(t.titleCatalog, categoryLede || `${t.catalogue} — ${t.heroSub}`);

  // Show the first page again whenever the filters change.
  const filterKey = filtersToSearch(filters);
  const [shownKey, setShownKey] = useState(filterKey);
  if (shownKey !== filterKey) {
    setShownKey(filterKey);
    setLimit(PAGE);
  }

  const query = filters.query.trim();
  const matched = useMemo(() => (query ? searchProducts(searchIndex, query) : products), [query, searchIndex, products]);
  const maxAll = useMemo(() => products.reduce((m, p) => Math.max(m, p.price), 0), [products]);
  const scale = usePriceScale(maxAll);

  // Price + stock filters also drive the per-aisle counts in the sidebar.
  const priced = useMemo(
    () => (filters.maxPrice === null ? matched : matched.filter((p) => p.price <= (filters.maxPrice ?? 0))),
    [matched, filters.maxPrice],
  );
  const scoped = useMemo(() => (filters.inStock ? priced.filter((p) => p.stock > 0) : priced), [priced, filters.inStock]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of scoped) map.set(String(p.category_id), (map.get(String(p.category_id)) || 0) + 1);
    return map;
  }, [scoped]);
  const inStockCount = useMemo(
    () =>
      priced.filter((p) => p.stock > 0 && (filters.category === "all" || String(p.category_id) === filters.category))
        .length,
    [priced, filters.category],
  );

  const results = useMemo(() => {
    const list = filters.category === "all" ? [...scoped] : scoped.filter((p) => String(p.category_id) === filters.category);
    const sort: Sort = filters.sort;
    if (sort === "best") list.sort((a, b) => (b.sold || 0) - (a.sold || 0) || Number(b.stock > 0) - Number(a.stock > 0));
    else if (sort === "price-asc") list.sort((a, b) => a.price - b.price);
    else if (sort === "price-desc") list.sort((a, b) => b.price - a.price);
    else if (sort === "name") list.sort((a, b) => nameIn(a, lang).localeCompare(nameIn(b, lang), lang));
    else if (!query)
      list.sort(
        (a, b) =>
          Number(b.stock > 0) - Number(a.stock > 0) ||
          Number(!!b.featured) - Number(!!a.featured) ||
          (b.sold || 0) - (a.sold || 0),
      );
    return list;
  }, [scoped, filters.category, filters.sort, query, lang]);

  const aisle = activeCat ? aisleStyle(activeCat.id) : null;
  const AisleIcon = aisle?.icon;
  const description = categoryLede;
  const shown = Math.min(limit, results.length);

  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (query) chips.push({ key: "q", label: `« ${query} »`, clear: () => setFilters({ query: "" }) });
  if (activeCat) chips.push({ key: "cat", label: categoryName(activeCat), clear: () => setFilters({ category: "all" }) });
  if (filters.maxPrice !== null)
    chips.push({
      key: "max",
      label: fill(t.upTo, { price: money(filters.maxPrice) }),
      clear: () => setFilters({ maxPrice: null }),
    });
  if (filters.inStock) chips.push({ key: "stock", label: t.inStock, clear: () => setFilters({ inStock: false }) });

  const sorts: { value: Sort; label: string }[] = [
    { value: "relevance", label: t.relevance },
    { value: "best", label: t.best },
    { value: "price-asc", label: t.priceAsc },
    { value: "price-desc", label: t.priceDesc },
    { value: "name", label: t.nameAsc },
  ];

  const panelProps = { counts, scopedTotal: scoped.length, inStockCount, scale };

  return (
    <section className="catalog">
      <header className="page-head catalog-head" style={activeCat ? aisleVars(activeCat.id) : undefined}>
        <div className="shell">
          <nav className="crumbs" aria-label={t.mainNav}>
            <button type="button" onClick={() => nav("home")}>
              {t.home}
            </button>
            <ChevronRight size={12} className="flip-rtl" />
            {activeCat ? (
              <>
                <button type="button" onClick={() => goCatalog()}>
                  {t.catalogue}
                </button>
                <ChevronRight size={12} className="flip-rtl" />
                <span aria-current="page">{categoryName(activeCat)}</span>
              </>
            ) : (
              <span aria-current="page">{t.catalogue}</span>
            )}
          </nav>
          <div className="page-head-row">
            <div className="page-head-copy">
              <Kicker tone="orange">{t.kickerCatalog}</Kicker>
              <h1 className="page-title">
                {activeCat ? categoryName(activeCat) : t.catalogTitle}
                <sup>{loading ? "—" : integer(results.length)}</sup>
              </h1>
              {query ? (
                <p className="page-lede">{fill(t.resultsFor, { query })}</p>
              ) : (
                description && <p className="page-lede">{description}</p>
              )}
            </div>
            {aisle && AisleIcon ? (
              <div className="aisle-badge" aria-hidden="true">
                <AisleIcon size={30} strokeWidth={1.8} />
                <b>{aisle.code}</b>
                <small>
                  {integer(activeCat?.count || 0)} {t.references}
                </small>
              </div>
            ) : (
              <div className="catalog-ticket" aria-hidden="true">
                <span>RAYONS · INDEX</span>
                <b>{integer(products.length)}</b>
                <small>{t.heroStat}</small>
                <Barcode id={2697} />
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="shell catalog-layout">
        <aside className="catalog-side" aria-label={t.filters}>
          <FilterPanel idPrefix="side" {...panelProps} />
        </aside>

        <div className="catalog-main" id="catalog-results">
          <div className="catalog-toolbar">
            <button type="button" className="btn btn-ghost catalog-filter-btn" onClick={() => setSheetOpen(true)}>
              <SlidersHorizontal size={16} />
              {t.filters}
              {chips.length > 0 && <b>{chips.length}</b>}
            </button>
            <p className="catalog-count" aria-live="polite">
              {loading ? t.loading : fill(t.showing, { shown: integer(shown), total: integer(results.length) })}
            </p>
            <label className="sort-select">
              <span>{t.sortShort}</span>
              <select
                value={filters.sort}
                onChange={(event) => setFilters({ sort: event.target.value as Sort })}
                aria-label={t.sort}
              >
                {sorts.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
          </div>

          {chips.length > 0 && (
            <ul className="chips" aria-label={t.activeFilters}>
              {chips.map((chip) => (
                <li key={chip.key}>
                  <button
                    type="button"
                    className="chip"
                    onClick={chip.clear}
                    aria-label={fill(t.removeFilter, { label: chip.label })}
                  >
                    {chip.label}
                    <X size={13} strokeWidth={2.6} />
                  </button>
                </li>
              ))}
              {chips.length > 1 && (
                <li>
                  <button type="button" className="link-quiet" onClick={resetFilters}>
                    {t.clear}
                  </button>
                </li>
              )}
            </ul>
          )}

          {loading ? (
            <div className="pgrid">
              {Array.from({ length: 9 }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: loading placeholders
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          ) : catalogError && !products.length ? (
            <div className="state-box">
              <p>{t.catalogUnavailable}</p>
              <button type="button" className="btn btn-ink" onClick={retryCatalog}>
                {t.retryCatalog}
              </button>
            </div>
          ) : results.length === 0 ? (
            <div className="empty-shelf">
              <div className="empty-label" aria-hidden="true">
                <span className="empty-label-band">
                  <span>{aisle?.code || "SB"}</span>
                  <span>000</span>
                </span>
                <b>0</b>
                <Barcode id={404} />
              </div>
              <h2>{t.noResults}</h2>
              <p>{t.noResultsHint}</p>
              <button type="button" className="btn btn-primary" onClick={resetFilters}>
                {t.reset}
                <ArrowRight size={17} className="flip-rtl" />
              </button>
              <div className="hero-quick">
                <span>{t.popularSearches}</span>
                {t.quickSearches.map((q) => (
                  <button key={q} type="button" onClick={() => goCatalog({ query: q })}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <ProductGrid products={results.slice(0, limit)} />
              {shown < results.length && (
                <div className="load-more">
                  <div className="load-more-meter" aria-hidden="true">
                    <span style={{ inlineSize: `${(shown / results.length) * 100}%` }} />
                  </div>
                  <p>{fill(t.showing, { shown: integer(shown), total: integer(results.length) })}</p>
                  <button type="button" className="btn btn-ink" onClick={() => setLimit((n) => n + PAGE)}>
                    {t.loadMore}
                    <ChevronDown size={17} />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <Dialog
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        labelledBy="filters-title"
        variant="sheet"
        className="filters-sheet"
      >
        <div className="panel-head">
          <div>
            <Kicker tone="orange">{t.kickerCatalog}</Kicker>
            <h2 id="filters-title">{t.filters}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={() => setSheetOpen(false)} aria-label={t.close} data-autofocus>
            <X size={20} />
          </button>
        </div>
        <div className="panel-scroll">
          <FilterPanel idPrefix="sheet" {...panelProps} />
        </div>
        <div className="panel-foot">
          <button
            type="button"
            className="btn btn-primary btn-block btn-lg"
            onClick={() => {
              setSheetOpen(false);
              document.getElementById("catalog-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            {fill(t.showResults, { count: integer(results.length) })}
            <ArrowRight size={18} className="flip-rtl" />
          </button>
        </div>
      </Dialog>
    </section>
  );
}
