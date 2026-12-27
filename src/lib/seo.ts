/**
 * Head metadata for the storefront SPA (client-side rendering: every page
 * updates its own tags after navigation).
 *
 * Dependency-free and safe to import anywhere: every exported function is a
 * no-op when `document` / `window` are unavailable (SSR, tests, build tools).
 *
 * One URL per language: the app switches French / Arabic client-side on the
 * same path, so `canonical` and every `hreflang` alternate point at that path.
 */

export const SITE_NAME = "SOHOFIBRICO";

/** Fallback description, identical to the one shipped in `index.html`. */
export const DEFAULT_DESCRIPTION =
  "SOHOFIBRICO — matériaux, outillage et fournitures de confiance pour tous vos projets au Maroc.";

/** Social sharing image used when a page does not provide its own. */
export const DEFAULT_IMAGE = "/hero-workshop.webp";

export const DEFAULT_OG_TYPE = "website";

export type SeoInput = {
  title: string;
  /** Plain-text summary; falls back to `DEFAULT_DESCRIPTION`. */
  description?: string;
  /** Route to canonicalise (e.g. "/catalogue"). Defaults to the current pathname. */
  path?: string;
  /** Path or absolute URL; resolved against the current origin. */
  image?: string;
  type?: "website" | "product";
};

const canUseDom = () => typeof document !== "undefined" && typeof window !== "undefined";

/** Collapse whitespace and trim: metadata values are single-line strings. */
const clean = (value: string) => value.replace(/\s+/g, " ").trim();

/** Absolute URL for a site-relative path (or an untouched absolute URL). */
export const absoluteUrl = (value: string) => {
  const raw = (value || "").trim();
  if (!raw) return "";
  // Already absolute (http:, https:, data:, protocol-relative) -> leave as is.
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(raw)) return raw;
  const origin = canUseDom() ? window.location.origin : "";
  if (!origin) return raw;
  return `${origin}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

/**
 * Path normalised for canonicals: leading slash, no trailing slash, and no
 * query string or hash (filters, sorts and `#anchors` are not separate pages).
 */
export const canonicalPath = (path?: string) => {
  const raw = (path ?? (canUseDom() ? window.location.pathname : "/")) || "/";
  const [pathname] = raw.split(/[?#]/);
  const withSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") || "/" : "/";
};

const upsertMeta = (attr: "name" | "property", key: string, content: string) => {
  const matches = Array.from(document.head.querySelectorAll<HTMLMetaElement>(`meta[${attr}="${key}"]`));
  const existing = matches[0];
  // Never leave a stale value behind, and never duplicate a tag.
  for (const extra of matches.slice(1)) extra.remove();
  if (!content) {
    existing?.remove();
    return;
  }
  const tag = existing ?? document.createElement("meta");
  if (!existing) {
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
};

const upsertLink = (rel: string, href: string, hreflang?: string) => {
  const matches = Array.from(document.head.querySelectorAll<HTMLLinkElement>("link[rel]")).filter(
    (link) =>
      link.getAttribute("rel") === rel &&
      (hreflang ? link.getAttribute("hreflang") === hreflang : !link.hasAttribute("hreflang")),
  );
  const existing = matches[0];
  for (const extra of matches.slice(1)) extra.remove();
  if (!href) {
    existing?.remove();
    return;
  }
  const link = existing ?? document.createElement("link");
  if (!existing) {
    link.setAttribute("rel", rel);
    if (hreflang) link.setAttribute("hreflang", hreflang);
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
};

/**
 * Applies the full set of document metadata for a page: title, description,
 * Open Graph, Twitter card, canonical and hreflang alternates.
 */
export function applySeo({ title, description, path, image, type = DEFAULT_OG_TYPE }: SeoInput) {
  if (!canUseDom()) return;

  const pageTitle = clean(title) || SITE_NAME;
  const pageDescription = (clean(description || "") || DEFAULT_DESCRIPTION).slice(0, 320);
  const route = canonicalPath(path);
  const url = absoluteUrl(route);
  const imageUrl = absoluteUrl(clean(image || "") || DEFAULT_IMAGE);

  document.title = pageTitle;

  upsertMeta("name", "description", pageDescription);
  upsertMeta("property", "og:title", pageTitle);
  upsertMeta("property", "og:description", pageDescription);
  upsertMeta("property", "og:url", url);
  upsertMeta("property", "og:type", type);
  upsertMeta("property", "og:site_name", SITE_NAME);
  upsertMeta("property", "og:image", imageUrl);
  upsertMeta("name", "twitter:card", "summary_large_image");
  upsertMeta("name", "twitter:title", pageTitle);
  upsertMeta("name", "twitter:description", pageDescription);
  upsertMeta("name", "twitter:image", imageUrl);

  upsertLink("canonical", url);
  upsertLink("alternate", url, "fr");
  upsertLink("alternate", url, "ar");
  upsertLink("alternate", url, "x-default");
}

/** Insert or update `<script type="application/ld+json" id={id}>` in `<head>`. */
export function applyJsonLd(id: string, data: unknown) {
  if (!canUseDom() || !id) return;
  const found = document.getElementById(id);
  const script =
    found && found.tagName === "SCRIPT" ? (found as HTMLScriptElement) : document.createElement("script");
  script.id = id;
  script.setAttribute("type", "application/ld+json");
  script.textContent = JSON.stringify(data);
  if (!script.parentNode) document.head.appendChild(script);
}

/** Remove a JSON-LD block (call on unmount so pages do not leak structured data). */
export function clearJsonLd(id: string) {
  if (!canUseDom() || !id) return;
  document.getElementById(id)?.remove();
}
