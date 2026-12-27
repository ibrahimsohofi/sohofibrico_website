import { ArrowRight, ArrowUpRight, Home } from "lucide-react";
import { useEffect } from "react";
import { HelpIndex, type LinkView, ViewLink, pageMeta } from "../components/InfoKit";
import { Kicker } from "../components/Primitives";
import { Barcode } from "../components/ProductVisual";
import { SearchBox } from "../components/SearchBox";
import { useDocumentTitle, useShop } from "../lib/context";
import { isAuthView } from "../lib/shop";

const QUICK: LinkView[] = ["orders", "faq", "contact", "returns"];

/**
 * 404 for any path the router does not know. The URL is kept as typed (so it
 * can be corrected or reported), and search engines are told not to index it.
 */
export function NotFoundPage() {
  const { t, nav, goCatalog } = useShop();
  useDocumentTitle(t.titlePageNotFound, t.notFoundPageText);
  const meta = pageMeta(t);
  const path = typeof location === "undefined" ? "/" : decodeURIComponent(location.pathname);

  // Client-only SPA: a robots meta is the closest thing to a real 404 status.
  useEffect(() => {
    const tag = document.createElement("meta");
    tag.name = "robots";
    tag.content = "noindex";
    document.head.appendChild(tag);
    return () => tag.remove();
  }, []);

  const quickLabel = (view: LinkView) => {
    if (isAuthView(view)) {
      return {
        login: t.loginNav,
        signup: t.signupNav,
        forgot: t.forgotLink,
        reset: t.resetNewPassword,
        verify: t.verifyNav,
      }[view];
    }
    if (view === "orders") return t.orders;
    if (view === "home") return t.home;
    if (view === "catalog") return t.catalogue;
    return meta[view].title;
  };

  return (
    <section className="info-page nf-page">
      <div className="nf-stage">
        <div className="shell nf-grid">
          <div className="nf-copy">
            <Kicker tone="orange">{t.notFoundKicker}</Kicker>
            <h1 className="nf-title">{t.notFoundPageTitle}</h1>
            <p className="nf-text">{t.notFoundPageText}</p>
            <p className="nf-path">
              <span>URL</span>
              <code dir="ltr">{path}</code>
            </p>
            <div className="nf-search">
              <SearchBox id="nf-search" variant="hero" />
            </div>
            <div className="nf-actions">
              <button type="button" className="btn btn-ink btn-lg" onClick={() => nav("home")}>
                <Home size={18} />
                {t.backHome}
              </button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => goCatalog()}>
                {t.browse}
                <ArrowRight size={18} className="flip-rtl" />
              </button>
            </div>
            <nav className="nf-quick" aria-label={t.notFoundHelp}>
              <span>{t.notFoundHelp}</span>
              <ul>
                {QUICK.map((view) => (
                  <li key={view}>
                    <ViewLink to={view} className="nf-quick-link">
                      {quickLabel(view)}
                      <ArrowUpRight size={14} className="flip-rtl" />
                    </ViewLink>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="nf-board" aria-hidden="true">
            <span className="nf-hook" />
            <div className="nf-tag">
              <span className="nf-tag-band">
                <span>ERR</span>
                <span>SB-0404</span>
              </span>
              <b>404</b>
              <span className="nf-tag-words">{t.notFoundKicker.split("·").pop()?.trim()}</span>
              <span className="nf-tag-path" dir="ltr">
                {path.length > 26 ? `${path.slice(0, 25)}…` : path}
              </span>
              <Barcode id={404} />
            </div>
            <span className="nf-tape">✱ {t.notFoundKicker} ✱</span>
          </div>
        </div>
      </div>

      <HelpIndex />
    </section>
  );
}
