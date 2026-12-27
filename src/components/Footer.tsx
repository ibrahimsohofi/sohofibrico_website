import { ArrowUpRight, MessageCircle, Phone } from "lucide-react";
import { useMemo } from "react";
import { aisleStyle } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { type InfoView, freeDeliveryFrom, money, whatsappUrl } from "../lib/shop";
import { SHOP, telHref } from "../lib/shopInfo";
import { ViewLink, pageMeta } from "./InfoKit";
import { Brand, Stamp } from "./Primitives";

const HELP_LINKS: InfoView[] = ["faq", "contact", "returns", "about"];
const LEGAL_LINKS: InfoView[] = ["legal", "terms", "privacy"];

export function Footer() {
  const { t, fill, nav, goCatalog, categories, categoryName, settings } = useShop();
  const aisles = useMemo(
    () => [...categories].filter((c) => c.count >= 5).sort((a, b) => b.count - a.count),
    [categories],
  );
  const wa = whatsappUrl(t.whatsappIntro);
  const year = new Date().getFullYear();
  const meta = pageMeta(t);
  const tel = telHref(SHOP.phone);

  return (
    <footer className="footer">
      <div className="shell footer-sign" aria-hidden="true">
        <span>SOHOFI</span>
        <span className="footer-sign-accent">BRICO</span>
      </div>
      <div className="shell footer-grid">
        <div className="footer-brand">
          <Brand caption={t.brandCaption} onClick={() => nav("home")} tone="paper" />
          <p>
            {t.footerLine}
            <br />
            <b>{t.sinceYear}</b>
          </p>
          <Stamp text={`${t.heroCaptionTag} ✱ ${t.trustAside} ✱ `} className="footer-stamp" />
        </div>
        <div className="footer-col">
          <h3>{t.footerRayons}</h3>
          <ul>
            {aisles.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => goCatalog({ category: String(c.id) })}>
                  <span className="footer-code">{aisleStyle(c.id).code}</span>
                  {categoryName(c)}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="footer-col">
          <h3>{t.footerService}</h3>
          <ul>
            <li>
              <button type="button" onClick={() => goCatalog()}>
                {t.catalogue}
              </button>
            </li>
            <li>
              <button type="button" onClick={() => nav("orders")}>
                {t.track}
              </button>
            </li>
            <li>
              <button type="button" onClick={() => goCatalog({ sort: "best" })}>
                {t.best}
              </button>
            </li>
          </ul>
          <ul className="footer-facts">
            {settings && <li>{fill(t.deliveryFrom, { fee: money(settings.delivery_fee) })}</li>}
            {settings && freeDeliveryFrom(settings) > 0 && (
              <li>{fill(t.deliveryFreeFrom, { amount: money(freeDeliveryFrom(settings)) })}</li>
            )}
            <li>{t.codInfo}</li>
          </ul>
        </div>
        <div className="footer-col">
          <h3>{t.footerHelp}</h3>
          <ul>
            {HELP_LINKS.map((view) => (
              <li key={view}>
                <ViewLink to={view} className="footer-link">
                  <span className="footer-code">{meta[view].code}</span>
                  {meta[view].title}
                </ViewLink>
              </li>
            ))}
          </ul>
        </div>
        <div className="footer-col">
          <h3>{t.footerVisit}</h3>
          <address>
            <b>SOHOFI BRICO</b>
            {SHOP.address && <span>{SHOP.address}</span>}
            <span>{t.locationLong}</span>
            <span>{t.pickupInfo}</span>
            {tel && (
              <a className="footer-tel" href={tel} dir="ltr">
                <Phone size={14} />
                {SHOP.phone}
              </a>
            )}
          </address>
          <div className="footer-cta">
            <ViewLink to="contact" className="footer-wa">
              {t.contactUs}
              <ArrowUpRight size={14} className="flip-rtl" />
            </ViewLink>
            {wa && (
              <a className="footer-wa" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={16} />
                {t.whatsapp}
                <ArrowUpRight size={14} className="flip-rtl" />
              </a>
            )}
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <div className="shell footer-legal-row">
          <nav className="footer-legal" aria-label={t.footerLegal}>
            {LEGAL_LINKS.map((view) => (
              <ViewLink key={view} to={view} className="footer-legal-link">
                {meta[view].title}
              </ViewLink>
            ))}
          </nav>
        </div>
        <div className="shell footer-bottom-inner">
          <span>{fill(t.copyright, { year })}</span>
          <span>{t.policy}</span>
          <span>{t.madeWithCare}</span>
        </div>
      </div>
    </footer>
  );
}
