/**
 * Shop identity and contact details used by the Contact, About and legal pages.
 *
 * FILL THESE IN BEFORE LAUNCH. Any empty string is rendered as a visible
 * "à compléter / يُستكمل" blank, so missing legal identifiers are obvious on
 * the page instead of silently disappearing. Phone and e-mail can also be set
 * at build time with VITE_SHOP_PHONE / VITE_SHOP_EMAIL.
 */
export type OpeningHours = { days: { fr: string; ar: string }; time: string; closed?: boolean };

const env = import.meta.env;

export const SHOP = {
  brand: "SOHOFI BRICO",
  /** Raison sociale, e.g. "SOHOFI BRICO SARL". */
  legalName: "",
  /** Forme juridique: SARL, SARL AU, SA, entreprise individuelle… */
  legalForm: "",
  /** Capital social, e.g. "100 000 DH". */
  capital: "",
  /** Directeur de la publication (legal representative). */
  director: "",
  /** Street address of the shop / registered office. */
  address: "",
  city: { fr: "Casablanca", ar: "الدار البيضاء" },
  country: { fr: "Maroc", ar: "المغرب" },
  /** Registre de commerce (RC) — number and court, e.g. "123456 — Casablanca". */
  rc: "",
  /** Identifiant commun de l'entreprise (ICE, 15 digits). */
  ice: "",
  /** Identifiant fiscal (IF). */
  taxId: "",
  /** Taxe professionnelle (ex-patente). */
  patente: "",
  /** CNDP declaration / authorisation receipt number (law 09-08). */
  cndp: "",
  /** Display format, e.g. "05 22 00 00 00". */
  phone: (env.VITE_SHOP_PHONE as string | undefined) || "",
  email: (env.VITE_SHOP_EMAIL as string | undefined) || "",
  /** Web host of the storefront (Netlify per netlify.toml). */
  host: "Netlify, Inc. — 512 2nd Street, Suite 200, San Francisco, CA 94107, USA — netlify.com",
  /** Google Maps search used by the click-to-load map on the Contact page. */
  mapQuery: "SOHOFI BRICO, Casablanca, Maroc",
  /** Leave empty until the real schedule is known: the page shows a blank. */
  hours: [] as OpeningHours[],
  /** Year the shop opened (also used on the Home page). */
  founded: 1998,
  /** Date shown as "last updated" on the legal pages (ISO yyyy-mm-dd). */
  legalUpdated: "2026-12-25",
};

/** International digits for a `tel:` link, or "" if the number is not set. */
export const telHref = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  return `tel:+${digits.startsWith("0") ? `212${digits.slice(1)}` : digits}`;
};
