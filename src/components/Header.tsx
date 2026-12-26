import { ArrowUpRight, Languages, Menu, Package, ShoppingBag, Store, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { aisleStyle, aisleVars } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { type InfoView, integer, money } from "../lib/shop";
import { Dialog } from "./Dialog";
import { INFO_ORDER, ViewLink, pageMeta } from "./InfoKit";
import { Brand } from "./Primitives";
import { SearchBox } from "./SearchBox";

const MENU_HELP: InfoView[] = INFO_ORDER;

function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang, t } = useShop();
  return (
    <button
      type="button"
      className={`lang-btn ${className}`}
      onClick={() => setLang(lang === "fr" ? "ar" : "fr")}
      aria-label={t.switchLang}
      lang={lang === "fr" ? "ar" : "fr"}
    >
      <Languages size={15} strokeWidth={2.2} />
      <span>{lang === "fr" ? "عربي" : "FR"}</span>
    </button>
  );
}

export function Header() {
  const { t, fill, nav, view, count, setCartOpen, categories, categoryName, goCatalog, filters, settings } = useShop();
  const [menuOpen, setMenuOpen] = useState(false);

  // "/" jumps to the catalogue search from anywhere outside a form field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], dialog[open]")) return;
      const input = document.getElementById("site-search");
      if (input) {
        event.preventDefault();
        input.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const aisles = useMemo(() => [...categories].filter((c) => c.count > 0).sort((a, b) => b.count - a.count), [categories]);
  const activeCategory = view === "catalog" ? filters.category : "";
  const helpMeta = pageMeta(t);
  const go = (run: () => void) => {
    setMenuOpen(false);
    run();
  };

  return (
    <>
      <a className="skip-link" href="#main">
        {t.skip}
      </a>
      <div className="topbar">
        <div className="shell topbar-inner">
          <span className="topbar-promo">
            <span className="topbar-star" aria-hidden="true">
              ✱
            </span>
            {t.promo}
          </span>
          <span className="topbar-info">
            {settings ? fill(t.deliveryFreeFrom, { amount: money(settings.free_delivery_from) }) : t.secure}
          </span>
          <span className="topbar-info topbar-cod">{t.secure}</span>
          <span className="topbar-loc">{t.location}</span>
        </div>
      </div>

      <header className="masthead">
        <div className="shell masthead-inner">
          <button type="button" className="icon-btn masthead-burger" onClick={() => setMenuOpen(true)} aria-label={t.menu}>
            <Menu size={20} strokeWidth={2.2} />
          </button>
          <Brand caption={t.brandCaption} onClick={() => nav("home")} />
          <div className="masthead-search">
            <SearchBox id="site-search" />
          </div>
          <nav className="masthead-nav" aria-label={t.mainNav}>
            <button
              type="button"
              className={view === "catalog" ? "is-active" : ""}
              aria-current={view === "catalog" ? "page" : undefined}
              onClick={() => goCatalog()}
            >
              {t.catalogue}
            </button>
            <button
              type="button"
              className={view === "orders" ? "is-active" : ""}
              aria-current={view === "orders" ? "page" : undefined}
              onClick={() => nav("orders")}
            >
              {t.orders}
            </button>
          </nav>
          <div className="masthead-actions">
            <LangToggle />
            <button
              type="button"
              className={`cart-btn${count ? " has-items" : ""}`}
              onClick={() => setCartOpen(true)}
              aria-label={`${t.viewCart} — ${fill(t.cartCount, { count })}`}
            >
              <ShoppingBag size={18} strokeWidth={2.2} />
              <span className="cart-btn-label">{t.viewCart}</span>
              <b key={count} className="cart-btn-count">
                {count > 99 ? "99+" : count}
              </b>
            </button>
          </div>
        </div>

        <nav className="aisle-strip" aria-label={t.indexLabel}>
          <div className="shell aisle-strip-inner">
            <button
              type="button"
              className={`aisle-tab aisle-tab-all${activeCategory === "all" ? " is-active" : ""}`}
              onClick={() => goCatalog()}
            >
              <span className="aisle-tab-code">ALL</span>
              {t.allCategoriesTile}
            </button>
            {aisles.map((c) => (
              <button
                key={c.id}
                type="button"
                style={aisleVars(c.id)}
                className={`aisle-tab${activeCategory === String(c.id) ? " is-active" : ""}`}
                aria-current={activeCategory === String(c.id) ? "page" : undefined}
                onClick={() => goCatalog({ category: String(c.id) })}
              >
                <span className="aisle-tab-code">{aisleStyle(c.id).code}</span>
                {categoryName(c)}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} labelledBy="menu-title" variant="menu" className="menu">
        <div className="panel-head">
          <div>
            <span className="kicker kicker-orange">SOHOFI BRICO</span>
            <h2 id="menu-title">{t.menu}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={() => setMenuOpen(false)} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>
        <div className="panel-scroll">
          <nav className="menu-links" aria-label={t.mainNav}>
            <button type="button" onClick={() => go(() => nav("home"))} data-autofocus>
              <Store size={18} />
              {t.home}
              <ArrowUpRight size={16} className="flip-rtl" />
            </button>
            <button type="button" onClick={() => go(() => goCatalog())}>
              <ShoppingBag size={18} />
              {t.catalogue}
              <ArrowUpRight size={16} className="flip-rtl" />
            </button>
            <button type="button" onClick={() => go(() => nav("orders"))}>
              <Package size={18} />
              {t.orders}
              <ArrowUpRight size={16} className="flip-rtl" />
            </button>
          </nav>
          <p className="menu-label">{t.footerRayons}</p>
          <ul className="menu-aisles">
            {aisles.map((c) => {
              const a = aisleStyle(c.id);
              const Icon = a.icon;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    style={aisleVars(c.id)}
                    onClick={() => go(() => goCatalog({ category: String(c.id) }))}
                  >
                    <span className="menu-aisle-icon">
                      <Icon size={16} strokeWidth={2.2} />
                    </span>
                    <span className="menu-aisle-name">{categoryName(c)}</span>
                    <small>{integer(c.count)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="menu-label">{t.footerHelp}</p>
          <ul className="menu-help">
            {MENU_HELP.map((page) => {
              const info = helpMeta[page];
              const Icon = info.icon;
              return (
                <li key={page}>
                  <ViewLink
                    to={page}
                    className={`menu-help-link${view === page ? " is-active" : ""}`}
                    onNavigate={() => setMenuOpen(false)}
                  >
                    <Icon size={16} strokeWidth={2.2} />
                    <span>{info.title}</span>
                    <small>{info.code}</small>
                  </ViewLink>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="panel-foot menu-foot">
          <span>{t.locationLong}</span>
          <LangToggle className="lang-btn-lg" />
        </div>
      </Dialog>
    </>
  );
}
