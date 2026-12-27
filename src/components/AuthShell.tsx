import { BadgeCheck, ChevronRight, MailCheck, Package, Send, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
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

/**
 * Contact verification for the signed-in shopper: confirm the e-mail (link) or the phone
 * (6-digit code) so the guest orders carrying that detail attach to the account. The API
 * only ever claims orders through a proven channel; this is where the shopper proves it.
 */
export function VerificationPanel() {
  const { t, fill, customer, verifySend, verifyConfirm, loadMyOrders, notify } = useShop();
  const [emailState, setEmailState] = useState<"idle" | "sending" | "sent" | "sent-console" | "failed">("idle");
  const [phoneState, setPhoneState] = useState<"idle" | "sending" | "sent" | "sent-console" | "failed">("idle");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [verifying, setVerifying] = useState(false);

  if (!customer) return null;
  const emailVerified = Boolean(customer.email_verified);
  const phoneVerified = Boolean(customer.phone_verified);
  if (emailVerified && (!customer.phone || phoneVerified)) return null;

  const send = async (channel: "email" | "phone") => {
    const set = channel === "email" ? setEmailState : setPhoneState;
    set("sending");
    try {
      const delivery = await verifySend(channel);
      set(delivery === "console" ? "sent-console" : "sent");
    } catch {
      set("failed");
    }
  };

  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = code.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      setCodeError(t.verifyCodeInvalid);
      return;
    }
    setVerifying(true);
    setCodeError("");
    try {
      const result = await verifyConfirm(cleaned, "phone");
      notify({
        tone: "ok",
        title: t.verifyCodeDone,
        text: result.claimedOrders > 0 ? fill(t.authClaimedOrders, { count: result.claimedOrders }) : undefined,
      });
      setCode("");
      void loadMyOrders();
    } catch {
      setCodeError(t.verifyCodeInvalid);
    } finally {
      setVerifying(false);
    }
  }

  const emailMessage =
    emailState === "sent"
      ? fill(t.verifySentEmail, { email: customer.email })
      : emailState === "sent-console"
        ? t.verifySentEmailConsole
        : emailState === "failed"
          ? t.verifySendFailed
          : "";
  const phoneMessage =
    phoneState === "sent"
      ? fill(t.verifySentCode, { phone: customer.phone || "" })
      : phoneState === "sent-console"
        ? t.verifySentCodeConsole
        : phoneState === "failed"
          ? t.verifySendFailed
          : "";
  const codeSent = phoneState === "sent" || phoneState === "sent-console";

  return (
    <div className="track-card auth-card verify-card">
      <AuthBand label={t.verifyPanelTitle} code="SB · VERIF" />
      <div className="track-card-body">
        <p className="verify-text">{t.verifyPanelText}</p>
        <ul className="verify-rows">
          <li className={`verify-row${emailVerified ? " is-ok" : ""}`}>
            <span className="verify-icon">{emailVerified ? <BadgeCheck size={18} /> : <MailCheck size={18} />}</span>
            <span className="verify-main">
              <b>{emailVerified ? t.verifyEmailOk : t.verifyEmailPending}</b>
              <small dir="ltr">{customer.email}</small>
              {emailMessage && <small className="verify-msg">{emailMessage}</small>}
            </span>
            {!emailVerified && (
              <button
                type="button"
                className="btn btn-ghost verify-btn"
                disabled={emailState === "sending"}
                onClick={() => void send("email")}
              >
                <Send size={15} strokeWidth={2.2} />
                {emailState === "sending" ? t.verifySending : t.verifyResendEmail}
              </button>
            )}
          </li>
          {customer.phone && (
            <li className={`verify-row${phoneVerified ? " is-ok" : ""}`}>
              <span className="verify-icon">{phoneVerified ? <BadgeCheck size={18} /> : <Smartphone size={18} />}</span>
              <span className="verify-main">
                <b>{phoneVerified ? t.verifyPhoneOk : t.verifyPhonePending}</b>
                <small dir="ltr">{customer.phone}</small>
                {phoneMessage && <small className="verify-msg">{phoneMessage}</small>}
              </span>
              {!phoneVerified && (
                <button
                  type="button"
                  className="btn btn-ghost verify-btn"
                  disabled={phoneState === "sending"}
                  onClick={() => void send("phone")}
                >
                  <Smartphone size={15} strokeWidth={2.2} />
                  {phoneState === "sending" ? t.verifySending : t.verifySendCode}
                </button>
              )}
              {!phoneVerified && codeSent && (
                <form className="verify-code" onSubmit={confirmCode} noValidate>
                  <div className={`field${codeError ? " is-invalid" : ""}`}>
                    <label htmlFor="verify-code">{t.verifyCodeLabel}</label>
                    <input
                      id="verify-code"
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder={t.verifyCodePlaceholder}
                      dir="ltr"
                      value={code}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      aria-invalid={codeError ? true : undefined}
                    />
                    {codeError && <small className="field-error">{codeError}</small>}
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={verifying || code.length !== 6}>
                    {verifying ? t.verifyChecking : t.verifyCodeSubmit}
                  </button>
                </form>
              )}
            </li>
          )}
        </ul>
      </div>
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
