import { AlertTriangle, Check, X } from "lucide-react";
import { useShop } from "../lib/context";

export function Toasts() {
  const { toasts, dismiss, t } = useShop();
  return (
    <section className="toasts" aria-label={t.notifications} aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
          <span className="toast-icon">
            {toast.tone === "ok" ? <Check size={15} strokeWidth={3} /> : <AlertTriangle size={15} strokeWidth={2.4} />}
          </span>
          <div className="toast-text">
            <b>{toast.title}</b>
            {toast.text && <span>{toast.text}</span>}
          </div>
          {toast.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toast.action?.run();
                dismiss(toast.id);
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" className="toast-close" onClick={() => dismiss(toast.id)} aria-label={t.close}>
            <X size={14} />
          </button>
          <span className="toast-timer" aria-hidden="true" />
        </div>
      ))}
    </section>
  );
}
