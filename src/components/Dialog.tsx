import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";

/* Shared scroll lock so stacked dialogs (cart -> checkout) unlock only once. */
let locks = 0;
function lockScroll() {
  if (locks++ === 0) {
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.setProperty("--scrollbar-gap", `${gap}px`);
    document.documentElement.classList.add("scroll-locked");
  }
}
function unlockScroll() {
  if (locks > 0 && --locks === 0) document.documentElement.classList.remove("scroll-locked");
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

type DialogProps = {
  open: boolean;
  onClose: () => void;
  /** id of the visible heading inside the dialog */
  labelledBy: string;
  /** "drawer" slides from the inline end, "menu" from the inline start, "sheet" rises from the bottom */
  variant?: "drawer" | "menu" | "sheet";
  className?: string;
  children: ReactNode;
};

/**
 * Modal built on the native <dialog> element: the rest of the page becomes
 * inert, Escape closes, Tab is kept inside, focus returns to the opener and
 * the page behind stops scrolling. Children only render while open.
 */
export function Dialog({ open, onClose, labelledBy, variant = "drawer", className = "", children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute("open", "");
      }
    }
    lockScroll();
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus]") || dialog.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      unlockScroll();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const cancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };
    // Some browsers force-close on repeated Escape; keep React state in sync.
    const closed = () => {
      if (openRef.current) onCloseRef.current();
    };
    dialog.addEventListener("cancel", cancel);
    dialog.addEventListener("close", closed);
    return () => {
      dialog.removeEventListener("cancel", cancel);
      dialog.removeEventListener("close", closed);
    };
  }, []);

  const trapTab = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${variant}`}
      aria-labelledby={labelledBy}
      onKeyDown={trapTab}
      onMouseDown={(event) => {
        // Only the ::backdrop area targets the <dialog> itself.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && <div className={`dialog-body ${className}`}>{children}</div>}
    </dialog>
  );
}
