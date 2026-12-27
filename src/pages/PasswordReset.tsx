import { Check, KeyRound, Send } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { AuthBand, AuthField, AuthShell, authInputProps } from "../components/AuthShell";
import { ViewLink } from "../components/InfoKit";
import { useDocumentTitle, useShop } from "../lib/context";
import { LIVE_ORDERING, isEmail } from "../lib/shop";

/** The reset link's token lives in the query string of /reinitialiser-mot-de-passe. */
const tokenFromLocation = () => {
  if (typeof location === "undefined") return "";
  const token = new URLSearchParams(location.search).get("token") || "";
  return token.trim();
};

/**
 * /mot-de-passe-oublie — ask for a reset link. The API answers the same
 * whether or not the address has an account, so this page never learns it
 * either: it only reports which delivery channel the server used.
 */
export function ForgotPasswordPage() {
  const { t, nav, forgotPassword } = useShop();
  useDocumentTitle(t.titleForgot);

  const [email, setEmail] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<"" | "webhook" | "console" | "none">("");
  const emailRef = useRef<HTMLInputElement>(null);

  const emailError = showErrors && !isEmail(email.trim()) ? t.invalidEmail : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    setError("");
    if (!isEmail(email.trim())) {
      emailRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      setSent(await forgotPassword(email));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell crumb={t.forgotLink} title={sent ? t.forgotSentTitle : t.forgotTitle} lede={t.forgotLede}>
      {sent ? (
        <div className="track-card auth-card">
          <AuthBand label={t.forgotBand} />
          <div className="track-card-body">
            <div className="auth-done">
              <span className="auth-done-icon">
                <Check size={20} strokeWidth={3} />
              </span>
              <p>{t.forgotSentText}</p>
            </div>
            {sent === "console" && <p className="form-alert is-soft">{t.forgotConsoleHint}</p>}
            <div className="track-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("login")}>
                {t.authBackToLogin}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <form className="track-card auth-card" onSubmit={submit} noValidate>
            <AuthBand label={t.forgotBand} />
            <div className="track-card-body">
              {!LIVE_ORDERING && <p className="form-alert is-soft">{t.authOffline}</p>}
              <AuthField id="forgot-email" label={t.authEmail} error={emailError}>
                <input
                  {...authInputProps("forgot-email", "email", emailError)}
                  ref={emailRef}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder={t.authEmailPlaceholder}
                  dir="ltr"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  data-autofocus
                />
              </AuthField>
              {error && (
                <p className="form-alert" role="alert">
                  {error}
                </p>
              )}
              <div className="track-actions">
                <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !LIVE_ORDERING}>
                  <Send size={17} strokeWidth={2.2} />
                  {busy ? t.forgotBusy : t.forgotAction}
                </button>
              </div>
            </div>
          </form>
          <p className="auth-switch">
            <ViewLink to="login" className="info-link">
              {t.authBackToLogin}
            </ViewLink>
          </p>
        </>
      )}
    </AuthShell>
  );
}

/**
 * /reinitialiser-mot-de-passe?token=… — choose the new password.
 * The token is single-use; a successful reset also signs the account out everywhere.
 */
export function ResetPasswordPage() {
  const { t, nav, resetPassword } = useShop();
  useDocumentTitle(t.titleReset);

  const token = tokenFromLocation();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkDead, setLinkDead] = useState(!token);
  const [done, setDone] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const passwordError =
    showErrors && !password
      ? t.authPasswordRequired
      : showErrors && [...password].length < 8
        ? t.authPasswordTooShort
        : undefined;
  const confirmError =
    showErrors && confirm !== password ? (confirm ? t.authPasswordMismatch : t.authConfirmRequired) : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    setError("");
    if (!password || [...password].length < 8) {
      passwordRef.current?.focus();
      return;
    }
    if (confirm !== password) {
      confirmRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      await resetPassword(token, password);
      setDone(true);
    } catch (err) {
      // A dead link is a page-level state: the shopper needs a fresh one, not a retry.
      const field = (err as Error & { field?: string }).field;
      if (field === "token") setLinkDead(true);
      else setError(err instanceof Error ? err.message : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  if (linkDead) {
    return (
      <AuthShell crumb={t.resetNewPassword} title={t.resetTitle} lede={t.resetLede}>
        <div className="track-card auth-card">
          <AuthBand label={t.resetBand} />
          <div className="track-card-body">
            <p className="form-alert" role="alert">
              {token ? t.authResetInvalid : t.authNoToken}
            </p>
            <div className="track-actions">
              <ViewLink to="forgot" className="btn btn-primary btn-lg">
                {t.authRequestNewLink}
              </ViewLink>
            </div>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell crumb={t.resetNewPassword} title={t.resetDoneTitle} lede={t.resetDoneText}>
        <div className="track-card auth-card">
          <AuthBand label={t.resetBand} />
          <div className="track-card-body">
            <div className="auth-done">
              <span className="auth-done-icon">
                <Check size={20} strokeWidth={3} />
              </span>
              <p>{t.resetDoneText}</p>
            </div>
            <div className="track-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("login")}>
                {t.authGoLogin}
              </button>
            </div>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell crumb={t.resetNewPassword} title={t.resetTitle} lede={t.resetLede}>
      <form className="track-card auth-card" onSubmit={submit} noValidate>
        <AuthBand label={t.resetBand} />
        <div className="track-card-body">
          {!LIVE_ORDERING && <p className="form-alert is-soft">{t.authOffline}</p>}
          <AuthField id="reset-password" label={t.resetNewPassword} error={passwordError} help={t.authPasswordHelp}>
            <input
              {...authInputProps("reset-password", "password", passwordError)}
              ref={passwordRef}
              type="password"
              autoComplete="new-password"
              placeholder={t.authPasswordPlaceholder}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-autofocus
            />
          </AuthField>
          <AuthField id="reset-confirm" label={t.resetConfirmPassword} error={confirmError} help={t.resetMatchHelp}>
            <input
              {...authInputProps("reset-confirm", "confirm", confirmError)}
              ref={confirmRef}
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </AuthField>
          {error && (
            <p className="form-alert" role="alert">
              {error}
            </p>
          )}
          <div className="track-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !LIVE_ORDERING}>
              <KeyRound size={17} strokeWidth={2.2} />
              {busy ? t.resetBusy : t.resetAction}
            </button>
          </div>
        </div>
      </form>
    </AuthShell>
  );
}
