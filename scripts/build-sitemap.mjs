#!/usr/bin/env node
// Writes public/sitemap.xml and public/robots.txt from the static catalogue
// (public/catalog.json) and the storefront routes (src/lib/shop.ts).
//
//   bun run sitemap                                     # SITE_URL=https://sohofibrico.ma
//   SITE_URL=https://staging.example bun run sitemap   # another origin
//
// No dependencies: Node 18+ or Bun. The route lists are read from src/lib/shop.ts
// (PAGE_PATHS, AUTH_PATHS, STAFF_PATH) so both files follow the router.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..");
const CATALOG_FILE = join(APP_ROOT, "public/catalog.json");
const SHOP_SOURCE = join(APP_ROOT, "src/lib/shop.ts");
const SITEMAP_FILE = join(APP_ROOT, "public/sitemap.xml");
const ROBOTS_FILE = join(APP_ROOT, "public/robots.txt");

const SITE_URL = (process.env.SITE_URL || "https://sohofibrico.ma").replace(/\/+$/, "");

/** Information pages, used if src/lib/shop.ts cannot be parsed. */
const FALLBACK_INFO_PATHS = [
  { view: "about", path: "/a-propos" },
  { view: "contact", path: "/contact" },
  { view: "faq", path: "/faq" },
  { view: "legal", path: "/mentions-legales" },
  { view: "terms", path: "/cgv" },
  { view: "privacy", path: "/confidentialite" },
  { view: "returns", path: "/retours-garantie" },
];
/** Customer account pages (never indexed), used as a fallback for robots.txt. */
const FALLBACK_AUTH_PATHS = [
  { view: "login", path: "/connexion" },
  { view: "signup", path: "/inscription" },
  { view: "forgot", path: "/mot-de-passe-oublie" },
  { view: "reset", path: "/reinitialiser-mot-de-passe" },
  { view: "verify", path: "/verification" },
];
const FALLBACK_STAFF_PATH = "/equipe";
/** Customer-only route that is not part of the router's path tables. */
const ORDERS_PATH = "/commandes";

/** Reads `export const NAME = { key: "/path", … } as const;` from the router source. */
function parseRoutes(source, name) {
  const block = source.match(new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\} as const;`));
  if (!block) return [];
  return [...block[1].matchAll(/(\w+)\s*:\s*"([^"]+)"/g)].map(([, view, path]) => ({ view, path }));
}

function parseStaffPath(source) {
  return source.match(/export const STAFF_PATH = "([^"]+)"/)?.[1] || FALLBACK_STAFF_PATH;
}

const routesFromShop = async () => {
  let source = "";
  try {
    source = await readFile(SHOP_SOURCE, "utf8");
  } catch {
    /* router source not found: fall back to the lists below */
  }
  const info = parseRoutes(source, "PAGE_PATHS");
  const auth = parseRoutes(source, "AUTH_PATHS");
  return {
    info: info.length ? info : FALLBACK_INFO_PATHS,
    auth: auth.length ? auth : FALLBACK_AUTH_PATHS,
    staff: parseStaffPath(source),
  };
};

const escapeXml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const absolute = (path) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

const urlEntry = ({ path, lastmod, changefreq, priority }) => {
  const lines = [`    <loc>${escapeXml(absolute(path))}</loc>`];
  if (lastmod) lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
  if (changefreq) lines.push(`    <changefreq>${changefreq}</changefreq>`);
  if (priority) lines.push(`    <priority>${priority}</priority>`);
  return `  <url>\n${lines.join("\n")}\n  </url>`;
};

async function main() {
  if (!process.env.SITE_URL) {
    console.warn(
      `[sitemap] SITE_URL is not set: falling back to ${SITE_URL}. ` +
        `Set SITE_URL to the public origin (e.g. SITE_URL=${SITE_URL}) before deploying.`,
    );
  }

  const catalog = JSON.parse(await readFile(CATALOG_FILE, "utf8"));
  const products = Array.isArray(catalog.products) ? catalog.products : [];
  const generatedAt = typeof catalog.generated_at === "string" ? catalog.generated_at : "";
  const { info, auth, staff } = await routesFromShop();

  const entries = [
    { path: "/", lastmod: generatedAt, changefreq: "daily", priority: "1.0" },
    { path: "/catalogue", lastmod: generatedAt, changefreq: "daily", priority: "0.9" },
    ...info.map((route) => ({ path: route.path, lastmod: generatedAt, changefreq: "monthly", priority: "0.5" })),
    ...products
      .filter((product) => Number.isSafeInteger(product?.id) && product.id > 0)
      .map((product) => ({
        path: `/produit/${product.id}`,
        lastmod: generatedAt,
        changefreq: "weekly",
        priority: "0.7",
      })),
  ];

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(urlEntry),
    "</urlset>",
    "",
  ].join("\n");

  // Customer-only and staff areas: reachable, but never worth indexing.
  const disallowed = [staff, ORDERS_PATH, ...auth.map((route) => route.path)];
  const robots = [
    "# SOHOFIBRICO — robots.txt",
    "# Generated by scripts/build-sitemap.mjs; edit that script, not this file.",
    "",
    "User-agent: *",
    "Allow: /",
    ...disallowed.map((path) => `Disallow: ${path}`),
    "",
    `Sitemap: ${absolute("/sitemap.xml")}`,
    "",
  ].join("\n");

  await writeFile(SITEMAP_FILE, sitemap, "utf8");
  await writeFile(ROBOTS_FILE, robots, "utf8");

  console.log(
    `[sitemap] ${resolve(SITEMAP_FILE)}: ${entries.length} URLs ` +
      `(${products.length} products, ${info.length} info pages) for ${SITE_URL}`,
  );
  console.log(`[robots]  ${resolve(ROBOTS_FILE)}: ${disallowed.length} disallowed paths`);
}

main().catch((error) => {
  console.error("[sitemap] failed:", error);
  process.exitCode = 1;
});
