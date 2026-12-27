import { ArrowUpRight, Heart, Languages, LogOut, Menu, Package, ShoppingBag, Store, User, UserRound, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { aisleStyle, aisleVars } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { type InfoView, freeDeliveryFrom, integer, money } from "../lib/shop";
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
  const {
    t,
    fill,
    nav,
    view,
    count,
    setCartOpen,
    categories,
    categoryName,
    goCatalog,
    filters,
    settings,
    customer,
    logout,
    favouriteCount,
  } = useShop();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  // A session can end in the background (revoked token): never leave the account drawer orphaned.
  useEffect(() => {
    if (!customer) setAccountOpen(false);
  }, [customer]);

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
  const firstName = customer ? customer.name.trim().split(/\s+/)[0] : "";
  const go = (run: () => void) => {
    setMenuOpen(false);
    run();
  };
  const openAccount = () => (customer ? setAccountOpen(true) : nav("login"));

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
            {settings
              ? freeDeliveryFrom(settings) > 0
                ? fill(t.deliveryFreeFrom, { amount: money(freeDeliveryFrom(settings)) })
                : fill(t.deliveryFrom, { fee: money(settings.delivery_fee) })
              : t.secure}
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
            <button
              type="button"
              className={`account-btn${customer ? " is-in" : ""}${view === "login" || view === "signup" ? " is-active" : ""}`}
              onClick={openAccount}
              aria-label={customer ? `${t.myAccount} — ${customer.name}` : t.signIn}
              aria-haspopup={customer ? "dialog" : undefined}
            >
              {customer ? <UserRound size={18} strokeWidth={2.2} /> : <User size={18} strokeWidth={2.2} />}
              <span className="account-btn-label">{customer ? firstName : t.signIn}</span>
            </button>
            <LangToggle />
            <button
              type="button"
              className={`cart-btn fav-btn${favouriteCount ? " has-items" : ""}${view === "catalog" && filters.favourites ? " is-active" : ""}`}
              onClick={() => goCatalog({ favourites: true })}
              aria-label={favouriteCount ? `${t.wishlist} — ${integer(favouriteCount)}` : t.wishlist}
            >
              <Heart size={18} strokeWidth={2.2} />
              <span className="cart-btn-label">{t.wishlistShort}</span>
              {favouriteCount > 0 && (
                <b key={favouriteCount} className="cart-btn-count">
                  {favouriteCount > 99 ? "99+" : favouriteCount}
                </b>
              )}
            </button>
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
            <button type="button" onClick={() => go(openAccount)}>
              {customer ? <UserRound size={18} /> : <User size={18} />}
              {customer ? t.myAccount : t.signIn}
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

      <Dialog
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        labelledBy="account-title"
        variant="drawer"
        className="account"
      >
        <div className="panel-head">
          <div>
            <span className="kicker kicker-orange">{t.authKicker}</span>
            <h2 id="account-title">{t.myAccount}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={() => setAccountOpen(false)} aria-label={t.close}>
            <X size={20} />
          </button>
        </div>
        <div className="panel-scroll account-body">
          {customer && (
            <>
              <p className="account-hello">{fill(t.accountGreeting, { name: customer.name })}</p>
              <dl className="account-facts">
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
            </>
          )}
        </div>
        <div className="panel-foot">
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              setAccountOpen(false);
              nav("orders");
            }}
          >
            <Package size={17} strokeWidth={2.2} />
            {t.orders}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              setAccountOpen(false);
              void logout();
            }}
          >
            <LogOut size={17} strokeWidth={2.2} />
            {t.signOut}
          </button>
        </div>
      </Dialog>
    </>
  );
}
