import { ChevronRight, LogIn, LogOut, Package, ShieldCheck, UserPlus, UserRound } from "lucide-react";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { ViewLink } from "../components/InfoKit";
import { Kicker } from "../components/Primitives";
import { useDocumentTitle, useShop } from "../lib/context";
import { LIVE_ORDERING, isEmail, normalisePhone } from "../lib/shop";

type Mode = "login" | "signup";
type FieldKey = "name" | "email" | "phone" | "password";

/** /connexion — sign in to an existing customer account. */
export function LoginPage() {
  return <AuthPage mode="login" />;
}

/** /inscription — create a customer account. */
export function SignupPage() {
  return <AuthPage mode="signup" />;
}

/**
 * Shared ticket-style account form. It reuses the order-tracking card
 * (`.track-card`) and the checkout field pattern, and also doubles as the
 * "signed in" screen once the shopper has a session.
 */
function AuthPage({ mode }: { mode: Mode }) {
  const { t, fill, nav, notify, customer, login, signup, logout } = useShop();
  const signingUp = mode === "signup";
  useDocumentTitle(signingUp ? t.titleSignup : t.titleLogin);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const errors: Partial<Record<FieldKey, string>> = {};
  if (signingUp && name.trim().length < 2) errors.name = t.nameRequired;
  if (!isEmail(email.trim())) errors.email = t.invalidEmail;
  if (signingUp && phone.trim() && !normalisePhone(phone)) errors.phone = t.invalidPhone;
  if (!password) errors.password = t.authPasswordRequired;
  else if (signingUp && [...password].length < 8) errors.password = t.authPasswordTooShort;
  const errorFor = (key: FieldKey) => (showErrors ? errors[key] : undefined);

  const field = (key: FieldKey, label: string, input: ReactNode, help?: string) => {
    const error = errorFor(key);
    return (
      <div className={`field${error ? " is-invalid" : ""}`}>
        <label htmlFor={`auth-${key}`}>{label}</label>
        {input}
        {error ? (
          <small className="field-error" id={`auth-${key}-err`}>
            {error}
          </small>
        ) : (
          help && <small className="field-help">{help}</small>
        )}
      </div>
    );
  };
  const inputProps = (key: FieldKey) => ({
    id: `auth-${key}`,
    name: key,
    value: key === "name" ? name : key === "email" ? email : key === "phone" ? phone : password,
    onChange: (event: { target: { value: string } }) => {
      const value = event.target.value;
      if (key === "name") setName(value);
      else if (key === "email") setEmail(value);
      else if (key === "phone") setPhone(value);
      else setPassword(value);
    },
    "aria-invalid": errorFor(key) ? true : undefined,
    "aria-describedby": errorFor(key) ? `auth-${key}-err` : undefined,
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    setFormError("");
    const first = (["name", "email", "phone", "password"] as FieldKey[]).find((key) => errors[key]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const digits = phone.trim() ? normalisePhone(phone) : null;
      const user = signingUp
        ? await signup({ name: name.trim(), email: email.trim(), phone: digits || "", password })
        : await login({ email: email.trim(), password });
      notify({ tone: "ok", title: fill(t.authWelcome, { name: user.name }), text: t.authWelcomeText });
      nav("orders");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  const pageTitle = customer ? t.authSignedInTitle : signingUp ? t.signupTitle : t.loginTitle;
  const pageLede = customer
    ? fill(t.authSignedInAs, { email: customer.email })
    : signingUp
      ? t.signupLede
      : t.loginLede;
  const crumbLabel = signingUp ? t.signupNav : t.loginNav;

  return (
    <section className="orders">
      <header className="page-head orders-head">
        <div className="shell">
          <nav className="crumbs" aria-label={t.mainNav}>
            <ViewLink to="home" className="crumbs-link">
              {t.home}
            </ViewLink>
            <ChevronRight size={12} className="flip-rtl" />
            <span aria-current="page">{crumbLabel}</span>
          </nav>
          <div className="page-head-row">
            <div className="page-head-copy">
              <Kicker tone="orange">{t.authKicker}</Kicker>
              <h1 className="page-title">{pageTitle}</h1>
              <p className="page-lede">{pageLede}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="shell orders-layout">
        <div className="orders-main">
          {customer ? (
            <div className="track-card auth-card">
              <div className="track-card-band">
                <span>{t.myAccount}</span>
                <span>SB · CLIENT</span>
              </div>
              <div className="track-card-body">
                <p className="auth-hello">{fill(t.accountGreeting, { name: customer.name })}</p>
                <dl className="auth-facts">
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
                <div className="track-actions">
                  <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("orders")}>
                    <Package size={17} strokeWidth={2.2} />
                    {t.orders}
                  </button>
                  <button type="button" className="btn btn-ghost btn-lg" onClick={() => void logout()}>
                    <LogOut size={17} strokeWidth={2.2} />
                    {t.signOut}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <form ref={formRef} className="track-card auth-card" onSubmit={submit} noValidate>
                <div className="track-card-band">
                  <span>{signingUp ? t.signupBand : t.loginBand}</span>
                  <span>SB · CLIENT</span>
                </div>
                <div className="track-card-body">
                  {!LIVE_ORDERING && <p className="form-alert is-soft">{t.authOffline}</p>}
                  {signingUp &&
                    field(
                      "name",
                      t.fullName,
                      <input {...inputProps("name")} autoComplete="name" spellCheck={false} data-autofocus />,
                    )}
                  {signingUp ? (
                    <div className="field-row">
                      {field(
                        "email",
                        t.authEmail,
                        <input
                          {...inputProps("email")}
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          placeholder={t.authEmailPlaceholder}
                          dir="ltr"
                          spellCheck={false}
                        />,
                      )}
                      {field(
                        "phone",
                        t.phoneOptional,
                        <input
                          {...inputProps("phone")}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder={t.phonePlaceholder}
                          dir="ltr"
                        />,
                        t.authPhoneHelp,
                      )}
                    </div>
                  ) : (
                    field(
                      "email",
                      t.authEmail,
                      <input
                        {...inputProps("email")}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        placeholder={t.authEmailPlaceholder}
                        dir="ltr"
                        spellCheck={false}
                        data-autofocus
                      />,
                    )
                  )}
                  {field(
                    "password",
                    t.authPassword,
                    <input
                      {...inputProps("password")}
                      type="password"
                      autoComplete={signingUp ? "new-password" : "current-password"}
                      placeholder={signingUp ? t.authPasswordPlaceholder : undefined}
                      maxLength={128}
                    />,
                    signingUp ? t.authPasswordHelp : undefined,
                  )}
                  {formError && (
                    <p className="form-alert" role="alert">
                      {formError}
                    </p>
                  )}
                  <div className="track-actions">
                    <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !LIVE_ORDERING}>
                      {signingUp ? <UserPlus size={17} strokeWidth={2.2} /> : <LogIn size={17} strokeWidth={2.2} />}
                      {busy ? t.authBusy : signingUp ? t.signupAction : t.signInAction}
                    </button>
                  </div>
                </div>
              </form>
              <p className="auth-switch">
                {signingUp ? t.haveAccount : t.noAccountYet}{" "}
                <ViewLink to={signingUp ? "login" : "signup"} className="info-link">
                  {signingUp ? t.signInAction : t.createAccount}
                </ViewLink>
              </p>
            </>
          )}
        </div>

        <aside className="orders-side">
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
          <div className="side-card">
            <h2>{t.authHelpTitle}</h2>
            <p>{t.authHelpText}</p>
            <ViewLink to="faq" className="btn btn-ghost btn-block">
              {t.authGoFaq}
            </ViewLink>
          </div>
        </aside>
      </div>
    </section>
  );
}
