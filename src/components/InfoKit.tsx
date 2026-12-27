import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  ChevronRight,
  CircleHelp,
  FileText,
  Info,
  type LucideIcon,
  Phone,
  RotateCcw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { Fragment, type MouseEvent, type ReactNode, useMemo } from "react";
import { type Block, FIELD_LABELS, type FieldKey } from "../lib/content";
import { useShop } from "../lib/context";
import type { Dict, Lang } from "../lib/i18n";
import {
  AUTH_PATHS,
  type AuthView,
  type InfoView,
  PAGE_PATHS,
  type View,
  freeDeliveryFrom,
  integer,
  money,
} from "../lib/shop";
import { SHOP, telHref } from "../lib/shopInfo";
import { Kicker } from "./Primitives";
import { Barcode } from "./ProductVisual";

/* ======================================================================
   Placeholders and variables
   ====================================================================== */

/** Visible "to be completed" marker for shop details that are not filled in yet. */
export function Blank() {
  const { t } = useShop();
  return <span className="info-blank">{t.blank}</span>;
}

/** Long date without time, in the shopper's language. */
export const formatDay = (iso: string, lang: Lang) => {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-MA", { dateStyle: "long" }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
};

/**
 * Values for `{key}` placeholders in `lib/content`.
 * `""` means "not filled in" (rendered as a blank); `undefined` means
 * "still loading" (catalogue settings), rendered as a quiet ellipsis.
 */
export type InfoVars = Record<string, string | undefined>;

export function useInfoVars(): InfoVars {
  const { lang, t, settings, products, categories } = useShop();
  return useMemo(() => {
    const amount = (value: number | undefined) =>
      value === undefined ? undefined : `${money(value)} ${t.currency}`;
    const loaded = products.length > 0;
    // A threshold of 0 means the shop never offers free delivery (same rule as
    // the API): the "offerte dès …" clause is then dropped from the prose.
    const freeNow = freeDeliveryFrom(settings);
    const freeClause =
      settings === undefined
        ? undefined
        : freeNow > 0
          ? lang === "ar"
            ? `، ومجاناً ابتداءً من ${amount(freeNow)} من المشتريات`
            : `, offerte dès ${amount(freeNow)} d’achats`
          : "";
    return {
      brand: SHOP.brand,
      legalName: SHOP.legalName,
      legalForm: SHOP.legalForm,
      capital: SHOP.capital,
      director: SHOP.director,
      address: SHOP.address,
      city: SHOP.city[lang],
      country: SHOP.country[lang],
      rc: SHOP.rc,
      ice: SHOP.ice,
      taxId: SHOP.taxId,
      patente: SHOP.patente,
      cndp: SHOP.cndp,
      phone: SHOP.phone,
      email: SHOP.email,
      host: SHOP.host,
      site: typeof window === "undefined" ? "" : window.location.hostname,
      fee: amount(settings?.delivery_fee),
      freeFrom: freeNow > 0 ? amount(freeNow) : undefined,
      freeClause,
      maxQty: settings ? integer(settings.max_quantity_per_line || 200) : undefined,
      refs: loaded ? integer(products.length) : undefined,
      aisles: loaded ? String(categories.filter((c) => c.count > 0).length) : undefined,
      founded: String(SHOP.founded),
      years: String(new Date().getFullYear() - SHOP.founded),
      updated: formatDay(SHOP.legalUpdated, lang),
    };
  }, [lang, t, settings, products, categories]);
}

/* ======================================================================
   Links to other views
   ====================================================================== */

export type LinkView = "home" | "catalog" | "orders" | AuthView | InfoView;
const LINK_VIEWS = new Set<string>([
  "home",
  "catalog",
  "orders",
  ...Object.keys(AUTH_PATHS),
  ...Object.keys(PAGE_PATHS),
]);
export const isLinkView = (value: string): value is LinkView => LINK_VIEWS.has(value);
export const hrefOf = (view: LinkView) =>
  view === "home"
    ? "/"
    : view === "catalog"
      ? "/catalogue"
      : view === "orders"
        ? "/commandes"
        : view in AUTH_PATHS
          ? AUTH_PATHS[view as AuthView]
          : PAGE_PATHS[view as InfoView];

/** Real `<a href>` (middle-click, copy link) that navigates inside the SPA on a normal click. */
export function ViewLink({
  to,
  className = "info-link",
  children,
  onNavigate,
}: {
  to: LinkView;
  className?: string;
  children: ReactNode;
  onNavigate?: () => void;
}) {
  const { nav, goCatalog } = useShop();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onNavigate?.();
    if (to === "catalog") goCatalog();
    else nav(to as View);
  };
  return (
    <a href={hrefOf(to)} className={className} onClick={onClick}>
      {children}
    </a>
  );
}

/* ======================================================================
   Rich text: {var}, [label](view), **bold**
   ====================================================================== */

const TOKEN = /\{(\w+)\}|\[([^\]]+)\]\((\w+)\)|\*\*(.+?)\*\*/g;

function VarValue({ name, value }: { name: string; value: string | undefined }) {
  // `freeClause` is an optional sentence fragment: empty means "omit", not "to fill in".
  if (name === "freeClause") return value ? <>{value}</> : null;
  if (value === undefined) return <span className="info-pending">…</span>;
  if (!value) return <Blank />;
  if (name === "phone") {
    const href = telHref(value);
    return (
      <a className="info-link" href={href} dir="ltr">
        {value}
      </a>
    );
  }
  if (name === "email") {
    return (
      <a className="info-link" href={`mailto:${value}`} dir="ltr">
        {value}
      </a>
    );
  }
  return <>{value}</>;
}

function renderRich(text: string, vars: InfoVars, prefix = "r"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const key = `${prefix}-${n++}`;
    const [, variable, label, target, bold] = match;
    if (variable) {
      out.push(<VarValue key={key} name={variable} value={vars[variable]} />);
    } else if (label && target) {
      out.push(
        isLinkView(target) ? (
          <ViewLink key={key} to={target}>
            {renderRich(label, vars, key)}
          </ViewLink>
        ) : (
          <Fragment key={key}>{renderRich(label, vars, key)}</Fragment>
        ),
      );
    } else if (bold) {
      out.push(<strong key={key}>{renderRich(bold, vars, key)}</strong>);
    }
    last = index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Rich({ text }: { text: string }) {
  const vars = useInfoVars();
  return <>{renderRich(text, vars)}</>;
}

/** Plain-text version of a rich string (search index, messages). */
export const plainText = (text: string, vars: InfoVars) =>
  text.replace(TOKEN, (_, variable?: string, label?: string, _target?: string, bold?: string) =>
    variable ? vars[variable] || "" : (label ?? bold ?? ""),
  );

export const blocksText = (blocks: Block[]) =>
  blocks
    .map((b) => (b.kind === "list" ? b.items.join(" ") : b.kind === "fields" ? "" : b.text))
    .join(" ");

/** Slot React nodes into a translated `{key}` template (e.g. links inside a sentence). */
export function richFill(template: string, slots: Record<string, ReactNode>): ReactNode[] {
  return template.split(/\{(\w+)\}/g).map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: split of a static template, never reordered
      <Fragment key={i}>{slots[part] ?? ""}</Fragment>
    ) : (
      part
    ),
  );
}

/* ======================================================================
   Content blocks
   ====================================================================== */

function fieldValue(key: FieldKey, lang: Lang): ReactNode {
  const raw: Record<FieldKey, string> = {
    legalName: SHOP.legalName,
    legalForm: SHOP.legalForm,
    capital: SHOP.capital,
    address: SHOP.address,
    rc: SHOP.rc,
    ice: SHOP.ice,
    taxId: SHOP.taxId,
    patente: SHOP.patente,
    phone: SHOP.phone,
    email: SHOP.email,
    director: SHOP.director,
    host: SHOP.host,
    cndp: SHOP.cndp,
  };
  const place = `${SHOP.city[lang]}, ${SHOP.country[lang]}`;
  if (key === "address") {
    return SHOP.address ? (
      `${SHOP.address}, ${place}`
    ) : (
      <>
        <Blank /> <span className="info-field-hint">{place}</span>
      </>
    );
  }
  return <VarValue name={key} value={raw[key]} />;
}

function FieldList({ keys }: { keys: FieldKey[] }) {
  const { lang } = useShop();
  return (
    <dl className="info-fields">
      {keys.map((key) => (
        <div key={key}>
          <dt>{FIELD_LABELS[lang][key]}</dt>
          <dd>{fieldValue(key, lang)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "p":
      return (
        <p>
          <Rich text={block.text} />
        </p>
      );
    case "list": {
      const items = block.items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static copy, never reordered
        <li key={i}>
          <Rich text={item} />
        </li>
      ));
      return block.ordered ? <ol className="info-list is-ordered">{items}</ol> : <ul className="info-list">{items}</ul>;
    }
    case "note": {
      const Icon = block.tone === "warn" ? AlertTriangle : Info;
      return (
        <aside className={`info-note is-${block.tone ?? "info"}`}>
          <Icon size={17} strokeWidth={2.2} />
          <p>
            <Rich text={block.text} />
          </p>
        </aside>
      );
    }
    case "fields":
      return <FieldList keys={block.keys} />;
  }
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static copy, never reordered
        <BlockView key={i} block={block} />
      ))}
    </>
  );
}

/* ======================================================================
   Page metadata, header and help index
   ====================================================================== */

export type PageMeta = { code: string; title: string; sub: string; docTitle: string; icon: LucideIcon; color: string };

/** One entry per information page; labels stay typed against the dictionary. */
export const pageMeta = (t: Dict): Record<InfoView, PageMeta> => ({
  faq: { code: "FAQ", title: t.pageFaq, sub: t.pageFaqSub, docTitle: t.titleFaq, icon: CircleHelp, color: "#e0a100" },
  contact: {
    code: "CTC",
    title: t.pageContact,
    sub: t.pageContactSub,
    docTitle: t.titleContact,
    icon: Phone,
    color: "#1d7486",
  },
  returns: {
    code: "RET",
    title: t.pageReturns,
    sub: t.pageReturnsSub,
    docTitle: t.titleReturns,
    icon: RotateCcw,
    color: "#5f7a2c",
  },
  terms: { code: "CGV", title: t.pageTerms, sub: t.pageTermsSub, docTitle: t.titleTerms, icon: FileText, color: "#12345c" },
  privacy: {
    code: "CNF",
    title: t.pagePrivacy,
    sub: t.pagePrivacySub,
    docTitle: t.titlePrivacy,
    icon: ShieldCheck,
    color: "#5d6873",
  },
  legal: { code: "MLG", title: t.pageLegal, sub: t.pageLegalSub, docTitle: t.titleLegal, icon: Scale, color: "#0b2340" },
  about: { code: "APR", title: t.pageAbout, sub: t.pageAboutSub, docTitle: t.titleAbout, icon: Building2, color: "#f76b03" },
});

export const INFO_ORDER: InfoView[] = ["faq", "contact", "returns", "terms", "privacy", "legal", "about"];

/** Index ticket shown on the right of the page header. */
export function DocTicket({ band, code, caption, seed }: { band: string; code: string; caption: string; seed: number }) {
  return (
    <div className="catalog-ticket info-ticket" aria-hidden="true">
      <span>{band}</span>
      <b>{code}</b>
      <small>{caption}</small>
      <Barcode id={seed} />
    </div>
  );
}

const seedOf = (text: string) => [...text].reduce((sum, ch, i) => sum + ch.charCodeAt(0) * (i + 3), 0);

export function InfoHead({
  view,
  kicker,
  title,
  lede,
  meta,
  aside,
}: {
  view: InfoView;
  kicker: string;
  title: ReactNode;
  lede?: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
}) {
  const { t } = useShop();
  const info = pageMeta(t)[view];
  return (
    <header className="page-head info-head" style={{ "--aisle": info.color } as React.CSSProperties}>
      <div className="shell">
        <nav className="crumbs" aria-label={t.mainNav}>
          <ViewLink to="home" className="crumbs-link">
            {t.home}
          </ViewLink>
          <ChevronRight size={12} className="flip-rtl" />
          <span>{t.helpKicker}</span>
          <ChevronRight size={12} className="flip-rtl" />
          <span aria-current="page">{info.title}</span>
        </nav>
        <div className="page-head-row">
          <div className="page-head-copy">
            <Kicker tone="orange">{kicker}</Kicker>
            <h1 className="page-title info-title">{title}</h1>
            {lede && <p className="page-lede">{lede}</p>}
            {meta && <div className="info-meta">{meta}</div>}
          </div>
          {aside ?? <DocTicket band={`SB · ${t.docRef}`} code={info.code} caption={info.sub} seed={seedOf(info.code)} />}
        </div>
      </div>
    </header>
  );
}

/** "Other useful pages": every information page except the current one. */
export function HelpIndex({ current }: { current?: InfoView }) {
  const { t } = useShop();
  const meta = pageMeta(t);
  return (
    <section className="shell help-index" aria-labelledby="help-index-title">
      <div className="help-index-head">
        <Kicker tone="orange">{t.helpKicker}</Kicker>
        <h2 id="help-index-title">{t.helpTitle}</h2>
      </div>
      <ul className="help-grid">
        {INFO_ORDER.filter((view) => view !== current).map((view) => {
          const info = meta[view];
          const Icon = info.icon;
          return (
            <li key={view} style={{ "--aisle": info.color } as React.CSSProperties}>
              <ViewLink to={view} className="help-card">
                <span className="help-card-top">
                  <span className="help-card-icon">
                    <Icon size={17} strokeWidth={2.2} />
                  </span>
                  <span className="help-card-code">{info.code}</span>
                </span>
                <b>{info.title}</b>
                <small>{info.sub}</small>
                <ArrowUpRight size={16} className="help-card-arrow flip-rtl" />
              </ViewLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
