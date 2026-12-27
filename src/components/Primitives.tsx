import { Check, Copy, Minus, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Dict } from "../lib/i18n";
import { ORDER_STEPS, copyText, money } from "../lib/shop";

/** Brand lock-up: logo mark on a tile + condensed wordmark. */
export function Brand({ caption, onClick, tone = "ink" }: { caption: string; onClick: () => void; tone?: "ink" | "paper" }) {
  return (
    <button type="button" className={`brand brand-${tone}`} onClick={onClick} aria-label="SOHOFI BRICO">
      <span className="brand-mark">
        <img src="/sohofibrico_icon.webp" alt="" width={40} height={40} />
      </span>
      <span className="brand-text">
        <b>
          SOHOFI<em>BRICO</em>
        </b>
        <small>{caption}</small>
      </span>
    </button>
  );
}

export function Price({ value, currency, size = "md" }: { value: number; currency: string; size?: "sm" | "md" | "lg" | "xl" }) {
  return (
    <span className={`price price-${size}`}>
      <b>{money(value)}</b>
      <small>{currency}</small>
    </span>
  );
}

export function Kicker({ children, tone }: { children: ReactNode; tone?: "orange" | "light" }) {
  return <span className={`kicker${tone ? ` kicker-${tone}` : ""}`}>{children}</span>;
}

export function SectionHead({
  index,
  kicker,
  title,
  action,
  tone,
}: {
  index?: string;
  kicker: string;
  title: string;
  action?: ReactNode;
  tone?: "light";
}) {
  return (
    <div className={`section-head${tone ? ` section-head-${tone}` : ""}`}>
      <div>
        <Kicker tone={tone === "light" ? "light" : "orange"}>
          {index && <span className="kicker-index">{index}</span>}
          {kicker}
        </Kicker>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}

type StepperProps = {
  value: number;
  max: number;
  min?: number;
  onChange: (value: number) => void;
  labels: { increase: string; decrease: string; qty: string };
  size?: "sm" | "md";
};
export function QtyStepper({ value, max, min = 1, onChange, labels, size = "md" }: StepperProps) {
  return (
    <fieldset className={`stepper stepper-${size}`} aria-label={labels.qty}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={labels.decrease}>
        <Minus size={size === "sm" ? 13 : 16} strokeWidth={2.4} />
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={labels.increase}>
        <Plus size={size === "sm" ? 13 : 16} strokeWidth={2.4} />
      </button>
    </fieldset>
  );
}

export function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="copy-button"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setDone(false), 1800);
        }
      }}
      aria-label={label}
    >
      {done ? <Check size={14} strokeWidth={3} /> : <Copy size={14} />}
      <span>{done ? copiedLabel : label}</span>
    </button>
  );
}

/** Order progress: pending -> confirmed -> shipped -> delivered (or cancelled). */
export function StatusTimeline({ status, t }: { status: string; t: Dict }) {
  if (status === "cancelled") {
    return (
      <div className="timeline-cancelled">
        <X size={16} strokeWidth={2.6} />
        <div>
          <b>{t.cancelled}</b>
          <p>{t.cancelledText}</p>
        </div>
      </div>
    );
  }
  const current = Math.max(0, ORDER_STEPS.indexOf(status as (typeof ORDER_STEPS)[number]));
  return (
    <ol className="timeline" aria-label={t.timeline}>
      {ORDER_STEPS.map((step, i) => (
        <li
          key={step}
          className={i < current ? "done" : i === current ? "current" : ""}
          aria-current={i === current ? "step" : undefined}
        >
          <span className="timeline-dot">{i < current ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
          <span className="timeline-label">{t[step]}</span>
        </li>
      ))}
    </ol>
  );
}

/** Endless horizontal ticker; content is duplicated for a seamless loop. */
export function Marquee({ items, className = "", reverse = false }: { items: ReactNode[]; className?: string; reverse?: boolean }) {
  const row = (hidden: boolean) => (
    <div className="marquee-row" aria-hidden={hidden || undefined}>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static decorative list
        <span className="marquee-item" key={i}>
          {item}
          <span className="marquee-sep" aria-hidden="true">
            ✱
          </span>
        </span>
      ))}
    </div>
  );
  return (
    <div className={`marquee${reverse ? " marquee-reverse" : ""} ${className}`}>
      <div className="marquee-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

/** Rotating circular stamp with the brand icon in its centre. */
export function Stamp({ text, className = "" }: { text: string; className?: string }) {
  // Several stamps can share a page: give each ring path its own id.
  const pathId = `stamp-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <div className={`stamp ${className}`} aria-hidden="true">
      <svg viewBox="0 0 200 200" className="stamp-ring">
        <defs>
          <path id={pathId} d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" />
        </defs>
        <text>
          <textPath href={`#${pathId}`}>{text}</textPath>
        </text>
      </svg>
      <span className="stamp-core">
        <img src="/sohofibrico_icon.webp" alt="" />
      </span>
    </div>
  );
}
