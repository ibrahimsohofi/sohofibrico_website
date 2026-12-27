import { LogIn, LogOut, Package, UserPlus } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { AuthBand, AuthField, AuthShell, VerificationPanel, authInputProps } from "../components/AuthShell";
import { ViewLink } from "../components/InfoKit";
import { useDocumentTitle, useShop } from "../lib/context";
import { type Customer, LIVE_ORDERING, isEmail, normalisePhone } from "../lib/shop";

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

  const bind = (key: FieldKey, set: (value: string) => void) => ({
    ...authInputProps(`auth-${key}`, key, errorFor(key)),
    value: key === "name" ? name : key === "email" ? email : key === "phone" ? phone : password,
    onChange: (event: { target: { value: string } }) => set(event.target.value),
  });
  const focusFirst = (key: FieldKey) =>
    formRef.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    setFormError("");
    const first = (["name", "email", "phone", "password"] as FieldKey[]).find((key) => errors[key]);
    if (first) {
      focusFirst(first);
      return;
    }
    setBusy(true);
    try {
      const digits = phone.trim() ? normalisePhone(phone) : null;
      let user: Customer;
      let toastText = t.authWelcomeText;
      if (signingUp) {
        const created = await signup({ name: name.trim(), email: email.trim(), phone: digits || "", password });
        user = created.user;
        // The account starts unverified: tell the shopper where the confirmation went.
        toastText =
          created.verification.email === "console"
            ? t.signupVerifyConsole
            : created.verification.email === "email"
              ? fill(t.signupVerifySent, { email: user.email })
              : created.verification.email === "failed"
                ? t.signupVerifyFailed
                : t.authWelcomeText;
      } else {
        user = await login({ email: email.trim(), password });
      }
      notify({ tone: "ok", title: fill(t.authWelcome, { name: user.name }), text: toastText });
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
    <AuthShell crumb={crumbLabel} title={pageTitle} lede={pageLede}>
      {customer ? (
        <div className="auth-stack">
        <div className="track-card auth-card">
          <AuthBand label={t.myAccount} />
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
        <VerificationPanel />
        </div>
      ) : (
        <>
          <form ref={formRef} className="track-card auth-card" onSubmit={submit} noValidate>
            <AuthBand label={signingUp ? t.signupBand : t.loginBand} />
            <div className="track-card-body">
              {!LIVE_ORDERING && <p className="form-alert is-soft">{t.authOffline}</p>}
              {signingUp && (
                <AuthField id="auth-name" label={t.fullName} error={errorFor("name")}>
                  <input {...bind("name", setName)} autoComplete="name" spellCheck={false} data-autofocus />
                </AuthField>
              )}
              {signingUp ? (
                <div className="field-row">
                  <AuthField id="auth-email" label={t.authEmail} error={errorFor("email")}>
                    <input
                      {...bind("email", setEmail)}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder={t.authEmailPlaceholder}
                      dir="ltr"
                      spellCheck={false}
                    />
                  </AuthField>
                  <AuthField id="auth-phone" label={t.phoneOptional} error={errorFor("phone")} help={t.authPhoneHelp}>
                    <input
                      {...bind("phone", setPhone)}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder={t.phonePlaceholder}
                      dir="ltr"
                    />
                  </AuthField>
                </div>
              ) : (
                <AuthField id="auth-email" label={t.authEmail} error={errorFor("email")}>
                  <input
                    {...bind("email", setEmail)}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder={t.authEmailPlaceholder}
                    dir="ltr"
                    spellCheck={false}
                    data-autofocus
                  />
                </AuthField>
              )}
              <AuthField
                id="auth-password"
                label={t.authPassword}
                error={errorFor("password")}
                help={signingUp ? t.authPasswordHelp : undefined}
              >
                <input
                  {...bind("password", setPassword)}
                  type="password"
                  autoComplete={signingUp ? "new-password" : "current-password"}
                  placeholder={signingUp ? t.authPasswordPlaceholder : undefined}
                  maxLength={128}
                />
              </AuthField>
              {!signingUp && (
                <p className="auth-forgot">
                  <ViewLink to="forgot" className="info-link">
                    {t.forgotLink}
                  </ViewLink>
                </p>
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
    </AuthShell>
  );
}
