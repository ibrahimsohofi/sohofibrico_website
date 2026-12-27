import { Component, type ErrorInfo, type ReactNode } from "react";
import { dictionaries, type Lang } from "../lib/i18n";

/** Language without the context: the boundary must render even if the provider itself failed. */
function crashLang(): Lang {
  try {
    return localStorage.getItem("sohofi-lang") === "ar" ? "ar" : "fr";
  } catch {
    return "fr";
  }
}

/**
 * Last-resort screen for a render error anywhere under the shop. It deliberately uses no
 * context, so it still paints if the provider or a page crashed, and offers the two exits
 * that always work: reload the URL, or go back to the home page.
 */
function CrashScreen() {
  const lang = crashLang();
  const t = dictionaries[lang];
  return (
    <div className="crash" dir={lang === "ar" ? "rtl" : "ltr"} role="alert">
      <div className="crash-card">
        <span className="crash-kicker">
          {lang === "ar" ? "خطأ 500 · المحطة" : "ERREUR 500 · POSTE DE TRAVAIL"}
        </span>
        <h1 className="crash-title">{t.errorTitle}</h1>
        <p className="crash-text">{t.errorText}</p>
        <div className="crash-actions">
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
            {t.errorReload}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => location.assign("/")}>
            {t.errorHome}
          </button>
        </div>
      </div>
    </div>
  );
}

type Props = { children: ReactNode };
type State = { crashed: boolean };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { crashed: false };

  static getDerivedStateFromError(): State {
    return { crashed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Storefront crashed:", error, info.componentStack);
    document.title = dictionaries[crashLang()].titleError;
  }

  render() {
    return this.state.crashed ? <CrashScreen /> : this.props.children;
  }
}
