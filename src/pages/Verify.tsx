import { AlertTriangle, ArrowRight, Check, MailCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AuthBand, AuthShell } from "../components/AuthShell";
import { useDocumentTitle, useShop } from "../lib/context";

/** The e-mail verification link carries its token in the query string: /verification?token=… */
const tokenFromLocation = () => {
  if (typeof location === "undefined") return "";
  return (new URLSearchParams(location.search).get("token") || "").trim();
};

type State =
  | { kind: "loading" }
  | { kind: "done"; channel: "email" | "phone"; claimed: number }
  | { kind: "invalid" }
  | { kind: "error"; message: string };

/**
 * Landing page of the e-mail verification link. It confirms the token once on load:
 * a confirmed address attaches the guest orders placed with it to the account.
 */
export default function VerifyEmailPage() {
  const { t, fill, nav, verifyConfirm, loadMyOrders } = useShop();
  useDocumentTitle(t.titleVerify);
  const token = tokenFromLocation();
  const [state, setState] = useState<State>(token ? { kind: "loading" } : { kind: "invalid" });
  const ran = useRef(false);

  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true;
    let alive = true;
    verifyConfirm(token)
      .then((result) => {
        if (!alive) return;
        setState({ kind: "done", channel: result.verified, claimed: result.claimedOrders });
      })
      .catch((err) => {
        if (!alive) return;
        const field = (err as Error & { field?: string }).field;
        setState(field === "token" ? { kind: "invalid" } : { kind: "error", message: err instanceof Error ? err.message : t.errNetwork });
      });
    return () => {
      alive = false;
    };
  }, [token, verifyConfirm, t.errNetwork]);

  // Confirming may have attached guest orders: refresh the list the account page reads.
  useEffect(() => {
    if (state.kind === "done") void loadMyOrders();
  }, [state.kind, loadMyOrders]);

  const title =
    state.kind === "done"
      ? state.channel === "phone"
        ? t.verifyPhoneDoneTitle
        : t.verifyEmailDoneTitle
      : state.kind === "invalid"
        ? t.verifyInvalidTitle
        : state.kind === "error"
          ? t.verifyFailedTitle
          : t.verifyTitle;
  const lede =
    state.kind === "done"
      ? state.channel === "phone"
        ? t.verifyPhoneDoneText
        : t.verifyEmailDoneText
      : state.kind === "invalid"
        ? t.verifyInvalidText
        : state.kind === "error"
          ? state.message
          : t.verifyLede;

  return (
    <AuthShell crumb={t.verifyNav} title={title} lede={lede}>
      <div className="track-card auth-card">
        <AuthBand label={t.verifyBand} />
        <div className="track-card-body">
          {state.kind === "loading" && <p className="account-orders-state">{t.verifyLoading}</p>}
          {state.kind === "done" && (
            <>
              <div className="auth-done">
                <span className="auth-done-icon">
                  <Check size={20} strokeWidth={3} />
                </span>
                <p>
                  {state.channel === "phone" ? t.verifyPhoneDoneText : t.verifyEmailDoneText}
                  {state.claimed > 0 && (
                    <>
                      <br />
                      <b>{fill(t.authClaimedOrders, { count: state.claimed })}</b>
                    </>
                  )}
                </p>
              </div>
              <div className="track-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("orders")}>
                  {t.verifyGoOrders}
                  <ArrowRight size={17} className="flip-rtl" />
                </button>
                <button type="button" className="btn btn-ghost btn-lg" onClick={() => nav("login")}>
                  {t.verifyGoAccount}
                </button>
              </div>
            </>
          )}
          {state.kind === "invalid" && (
            <>
              <p className="form-alert" role="alert">
                {token ? t.verifyInvalidText : t.verifyNoToken}
              </p>
              <div className="track-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("login")}>
                  <MailCheck size={17} strokeWidth={2.2} />
                  {t.verifyGoAccount}
                </button>
              </div>
            </>
          )}
          {state.kind === "error" && (
            <>
              <p className="form-alert" role="alert">
                <AlertTriangle size={16} strokeWidth={2.2} />
                {state.message}
              </p>
              <div className="track-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => nav("login")}>
                  {t.verifyGoAccount}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
