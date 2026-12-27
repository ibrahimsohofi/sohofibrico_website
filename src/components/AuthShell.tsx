import { ChevronRight, Package, ShieldCheck, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { useShop } from "../lib/context";
import { ViewLink } from "./InfoKit";
import { Kicker } from "./Primitives";

/** Shared chrome of the account pages: page head, ticket column and the two side cards. */
export function AuthShell({
  crumb,
  title,
  lede,
  children,
}: {
  crumb: string;
  title: ReactNode;
  lede?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useShop();
  return (
    <section className="orders">
      <header className="page-head orders-head">
        <div className="shell">
          <nav className="crumbs" aria-label={t.mainNav}>
            <ViewLink to="home" className="crumbs-link">
              {t.home}
            </ViewLink>
            <ChevronRight size={12} className="flip-rtl" />
            <span aria-current="page">{crumb}</span>
          </nav>
          <div className="page-head-row">
            <div className="page-head-copy">
              <Kicker tone="orange">{t.authKicker}</Kicker>
              <h1 className="page-title">{title}</h1>
              {lede && <p className="page-lede">{lede}</p>}
            </div>
          </div>
        </div>
      </header>

      <div className="shell orders-layout">
        <div className="orders-main">{children}</div>
        <aside className="orders-side">
          <AuthWhyCard />
          <AuthHelpCard />
        </aside>
      </div>
    </section>
  );
}

/** One account form field: label, control, and either the error or the help line. */
export function AuthField({
  id,
  label,
  error,
  help,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className={`field${error ? " is-invalid" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <small className="field-error" id={`${id}-err`}>
          {error}
        </small>
      ) : (
        help && <small className="field-help">{help}</small>
      )}
    </div>
  );
}

/** Props every account input shares: id, name, error wiring (values stay with the page). */
export const authInputProps = (id: string, name: string, error?: string) => ({
  id,
  name,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error ? `${id}-err` : undefined,
});

/** Ticket band above an account form, matching the order-tracking card. */
export function AuthBand({ label, code = "SB · CLIENT" }: { label: string; code?: string }) {
  return (
    <div className="track-card-band">
      <span>{label}</span>
      <span>{code}</span>
    </div>
  );
}

/** Side card: why an account is worth having. */
export function AuthWhyCard() {
  const { t } = useShop();
  return (
    <div className="side-card side-help">
      <h2>{t.authWhyTitle}</h2>
      <ul>
        <li>
          <UserRound size={16} />
          {t.authWhy1}
        </li>
        <li>
          <ShieldCheck size={16} />
          {t.authWhy2}
        </li>
        <li>
          <Package size={16} />
          {t.authWhy3}
        </li>
      </ul>
      <ViewLink to="contact" className="btn btn-primary btn-block">
        {t.contactUs}
      </ViewLink>
    </div>
  );
}

/** Side card: where to get help with an account. */
export function AuthHelpCard() {
  const { t } = useShop();
  return (
    <div className="side-card">
      <h2>{t.authHelpTitle}</h2>
      <p>{t.authHelpText}</p>
      <ViewLink to="faq" className="btn btn-ghost btn-block">
        {t.authGoFaq}
      </ViewLink>
    </div>
  );
}
