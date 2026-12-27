/**
 * Shop identity and contact details used by the Contact, About and legal pages.
 *
 * Every value can be supplied at build time (Vite `VITE_SHOP_*` variables, see
 * `.env.example`) so the same code deploys with the real company details without
 * editing this file. A value left empty is rendered as a visible "à compléter /
 * يُستكمل" blank, so missing legal identifiers are obvious on the page instead of
 * silently disappearing.
 */
export type OpeningHours = {
  days: { fr: string; ar: string };
  time: string;
  closed?: boolean;
};

const env = import.meta.env;

/** Environment value trimmed to a string, or the fallback when unset / blank. */
const read = (key: string, fallback = "") => {
  const value = (env as Record<string, unknown>)[key];
  const text = typeof value === "string" ? value.trim() : "";
  return text || fallback;
};

const brand = read("VITE_SHOP_BRAND", "SOHOFI BRICO");
const cityFr = read("VITE_SHOP_CITY", "Casablanca");
const cityAr = read("VITE_SHOP_CITY_AR", "الدار البيضاء");
const address = read("VITE_SHOP_ADDRESS");

/**
 * Opening hours from VITE_SHOP_HOURS: rows separated by ";" (or newlines), each
 * "Lun–Ven|الإثنين–الجمعة|08:00–19:00". The Arabic label is optional; a time of "fermé"
 * marks the row as closed. Empty value -> [] so the Contact page shows its "à compléter" blank.
 */
const parseHours = (raw: string): OpeningHours[] => {
  const rows: OpeningHours[] = [];
  for (const rawEntry of raw.split(/[;\n]/)) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    const [fr = "", ar = "", time = ""] = entry.split("|").map((part) => part.trim());
    if (!fr || !time) continue;
    rows.push({ days: { fr, ar: ar || fr }, time, closed: /^(ferm|مغلق|closed)/i.test(time) });
  }
  return rows;
};

export const SHOP = {
  brand,
  /** Raison sociale, e.g. "SOHOFI BRICO SARL". */
  legalName: read("VITE_SHOP_LEGAL_NAME"),
  /** Forme juridique: SARL, SARL AU, SA, entreprise individuelle… */
  legalForm: read("VITE_SHOP_LEGAL_FORM"),
  /** Capital social, e.g. "100 000 DH". */
  capital: read("VITE_SHOP_CAPITAL"),
  /** Directeur de la publication (legal representative). */
  director: read("VITE_SHOP_DIRECTOR"),
  /** Street address of the shop / registered office. */
  address,
  city: { fr: cityFr, ar: cityAr },
  country: { fr: "Maroc", ar: "المغرب" },
  /** Registre de commerce (RC) — number and court, e.g. "123456 — Casablanca". */
  rc: read("VITE_SHOP_RC"),
  /** Identifiant commun de l'entreprise (ICE, 15 digits). */
  ice: read("VITE_SHOP_ICE"),
  /** Identifiant fiscal (IF). */
  taxId: read("VITE_SHOP_TAX_ID"),
  /** Taxe professionnelle (ex-patente). */
  patente: read("VITE_SHOP_PATENTE"),
  /** CNDP declaration / authorisation receipt number (law 09-08). */
  cndp: read("VITE_SHOP_CNDP"),
  /** Display format, e.g. "05 22 00 00 00". */
  phone: read("VITE_SHOP_PHONE"),
  email: read("VITE_SHOP_EMAIL"),
  /** Web host of the storefront (Netlify per netlify.toml). */
  host: "Netlify, Inc. — 512 2nd Street, Suite 200, San Francisco, CA 94107, USA — netlify.com",
  /** Google Maps search used by the click-to-load map on the Contact page. */
  mapQuery: read(
    "VITE_SHOP_MAP_QUERY",
    [brand, address, cityFr, "Maroc"].filter(Boolean).join(", "),
  ),
  /** Leave empty until the real schedule is known: the page shows a blank. */
  hours: parseHours(read("VITE_SHOP_HOURS")),
  /** Year the shop opened (also used on the Home page). */
  founded: Number(read("VITE_SHOP_FOUNDED", "1998")) || 1998,
  /** Date shown as "last updated" on the legal pages (ISO yyyy-mm-dd). */
  legalUpdated: "2026-12-25",
};

/** International digits for a `tel:` link, or "" if the number is not set. */
export const telHref = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  return `tel:+${digits.startsWith("0") ? `212${digits.slice(1)}` : digits}`;
};
