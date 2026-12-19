import { ArrowUpRight, MessageCircle } from "lucide-react";
import { useMemo } from "react";
import { aisleStyle } from "../lib/catalogUi";
import { useShop } from "../lib/context";
import { money, whatsappUrl } from "../lib/shop";
import { Brand, Stamp } from "./Primitives";

export function Footer() {
  const { t, fill, nav, goCatalog, categories, categoryName, settings } = useShop();
  const aisles = useMemo(() => [...categories].filter((c) => c.count >= 5).sort((a, b) => b.count - a.count), [categories]);
  const wa = whatsappUrl(t.whatsappIntro);
  const year = new Date().getFullYear();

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
            {settings && <li>{fill(t.deliveryFreeFrom, { amount: money(settings.free_delivery_from) })}</li>}
            <li>{t.codInfo}</li>
          </ul>
        </div>
        <div className="footer-col">
          <h3>{t.footerVisit}</h3>
          <address>
            <b>SOHOFI BRICO</b>
            <span>{t.locationLong}</span>
            <span>{t.pickupInfo}</span>
          </address>
          {wa && (
            <a className="footer-wa" href={wa} target="_blank" rel="noreferrer">
              <MessageCircle size={16} />
              {t.whatsapp}
              <ArrowUpRight size={14} className="flip-rtl" />
            </a>
          )}
        </div>
      </div>
      <div className="footer-bottom">
        <div className="shell footer-bottom-inner">
          <span>{fill(t.copyright, { year })}</span>
          <span>{t.policy}</span>
          <span>{t.madeWithCare}</span>
        </div>
      </div>
    </footer>
  );
}
