#!/usr/bin/env node
// Launch readiness check for an online deploy. Reads the two env files (or the process
// environment when a value is not in the file) and reports what is still missing before the shop
// can take real orders.
//
//   bun run preflight                                  # backend/.env + .env (local defaults)
//   bun run preflight -- --backend backend/.env.production --frontend .env.production
//
// Exit code 1 when a blocker is missing. Nothing is printed from secret values.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

function join(base, path) {
  return path.startsWith("/") ? path : resolve(base, path);
}

function parseArgs(argv) {
  const args = { backend: join(ROOT, "backend/.env"), frontend: join(ROOT, ".env") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--backend" && argv[i + 1]) args.backend = resolve(argv[++i]);
    else if (argv[i] === "--frontend" && argv[i + 1]) args.frontend = resolve(argv[++i]);
  }
  return args;
}

/** Minimal .env reader: KEY=value lines, optional quotes, # comments. */
function readEnvFile(file) {
  const values = {};
  if (!existsSync(file)) return values;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

const args = parseArgs(process.argv.slice(2));
const backend = { ...readEnvFile(args.backend), ...process.env };
const frontend = { ...readEnvFile(args.frontend), ...process.env };

const checks = [];
const add = (group, level, label, ok, detail = "") => checks.push({ group, level, label, ok, detail });

const filled = (env, key) => String(env[key] ?? "").trim() !== "";
const isLocal = (value) => /(^|[/.])(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|[/]|$)/i.test(String(value || ""));

/* ---------------- frontend ---------------- */
const apiUrl = String(frontend.VITE_SHOP_API_URL || "").trim();
add("Storefront", "blocker", "VITE_SHOP_API_URL points at the public API (absolute https URL)", /^https?:\/\//i.test(apiUrl) && !isLocal(apiUrl), apiUrl === "/shop-api" ? "still the Vite dev proxy /shop-api" : apiUrl);

for (const key of ["VITE_SHOP_LEGAL_NAME", "VITE_SHOP_LEGAL_FORM", "VITE_SHOP_RC", "VITE_SHOP_ICE", "VITE_SHOP_TAX_ID", "VITE_SHOP_PATENTE", "VITE_SHOP_CNDP", "VITE_SHOP_ADDRESS", "VITE_SHOP_PHONE", "VITE_SHOP_EMAIL"]) {
  add("Legal identity", "blocker", key + " filled in", filled(frontend, key));
}
add("Legal identity", "warning", "VITE_SHOP_DIRECTOR / VITE_SHOP_CAPITAL filled in", filled(frontend, "VITE_SHOP_DIRECTOR") && filled(frontend, "VITE_SHOP_CAPITAL"));
add("Legal identity", "warning", "VITE_SHOP_HOURS filled in", filled(frontend, "VITE_SHOP_HOURS"));

/* ---------------- backend ---------------- */
const dbHost = String(backend.DB_HOST || "").trim();
add("API & database", "blocker", "DB_HOST is not loopback", filled(backend, "DB_HOST") && !isLocal(dbHost), dbHost);
add("API & database", "blocker", "DB_NAME / DB_USER / DB_PASSWORD set", filled(backend, "DB_NAME") && filled(backend, "DB_USER") && filled(backend, "DB_PASSWORD"));
if (filled(backend, "DB_HOST") && !isLocal(dbHost)) {
  add("API & database", "blocker", "DB_TLS=1 for a remote MySQL host", String(backend.DB_TLS || "").trim() === "1");
}
add("API & database", "blocker", "SHOP_AUTH_SECRET is at least 32 characters", String(backend.SHOP_AUTH_SECRET || "").trim().length >= 32);
add("API & database", "blocker", "SHOP_STAFF_SECRET is at least 32 characters", String(backend.SHOP_STAFF_SECRET || "").trim().length >= 32);
add("API & database", "blocker", "SHOP_STOREFRONT_URL is the public storefront URL", filled(backend, "SHOP_STOREFRONT_URL") && !isLocal(backend.SHOP_STOREFRONT_URL), String(backend.SHOP_STOREFRONT_URL || ""));
add("API & database", "blocker", "SHOP_ALLOWED_ORIGINS lists only the public storefront origin(s)", filled(backend, "SHOP_ALLOWED_ORIGINS") && !isLocal(backend.SHOP_ALLOWED_ORIGINS), String(backend.SHOP_ALLOWED_ORIGINS || ""));
add("API & database", "warning", "TRUST_PROXY=1 when served behind a reverse proxy / load balancer", String(backend.TRUST_PROXY || "").trim() === "1");
add("API & database", "warning", "SHOP_UPLOADS_DIR points at the product image folder (or VITE_SHOP_IMAGE_BASE is set)", filled(backend, "SHOP_UPLOADS_DIR") || filled(frontend, "VITE_SHOP_IMAGE_BASE"));
add("API & database", "warning", "VITE_SHOP_WHATSAPP set for the static-catalogue fallback button", filled(frontend, "VITE_SHOP_WHATSAPP"));

const mailReady = filled(backend, "RESEND_API_KEY") && filled(backend, "SHOP_EMAIL_FROM");
const waReady = filled(backend, "SHOP_WHATSAPP_WEBHOOK_URL");
add("Customer messages", "blocker", "A message channel is configured (Resend e-mail and/or WhatsApp gateway)", mailReady || waReady);
add("Customer messages", "blocker", "Resend e-mail configured so reset links and receipts leave the server", mailReady);
add("Customer messages", "warning", "SHOP_WHATSAPP_WEBHOOK_URL configured for phone verification codes and receipts", waReady);
add("Customer messages", "blocker", "Staff are told about new orders (SHOP_STAFF_ALERT_EMAIL and/or SHOP_STAFF_ALERT_WHATSAPP)", filled(backend, "SHOP_STAFF_ALERT_EMAIL") || filled(backend, "SHOP_STAFF_ALERT_WHATSAPP"));

/* ---------------- report ---------------- */
const groups = [...new Set(checks.map((check) => check.group))];
let blockers = 0;
let warnings = 0;
console.log(`Preflight — backend env: ${args.backend}`);
console.log(`            frontend env: ${args.frontend}\n`);
for (const group of groups) {
  console.log(group);
  for (const check of checks.filter((item) => item.group === group)) {
    if (!check.ok) check.level === "blocker" ? blockers++ : warnings++;
    const mark = check.ok ? "  ok  " : check.level === "blocker" ? " FAIL " : " warn ";
    const suffix = check.detail && !check.ok ? `  (${check.detail})` : "";
    console.log(`  [${mark}] ${check.label}${suffix}`);
  }
  console.log("");
}
console.log(blockers === 0 ? `Ready to launch (${warnings} warning${warnings === 1 ? "" : "s"} to review).` : `${blockers} blocker${blockers === 1 ? "" : "s"} and ${warnings} warning${warnings === 1 ? "" : "s"} remaining.`);
process.exit(blockers === 0 ? 0 : 1);
