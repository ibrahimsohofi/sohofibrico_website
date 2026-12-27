# Deploying SOHOFIBRICO online

The shop is two parts:

| Part | What it is | Where it goes |
| --- | --- | --- |
| Storefront | React/Vite static build in `dist/` | Netlify (`netlify.toml` is ready) or any static host |
| API | Express + MySQL service in `backend/` (`PORT`, default 5001) | Any persistent Node host: Railway, Render, Fly.io, a VPS… (`backend/Dockerfile` is ready) |

The API is **not** a Netlify Function: it keeps a MySQL connection pool, a 30-second stock-hold
expiry worker and in-memory rate limiters, so it needs a long-running process. MySQL must be a
managed MySQL 8 server reachable from the API (Railway's MySQL, Aiven, DigitalOcean, RDS, OVH…).

Before deploying anything, create the two production env files from the examples and run the
readiness check:

```bash
cp production.env.example .env.production                          # storefront (Vite build-time)
cp backend/.env.example backend/.env.production                    # API
# fill both in — see the checklists below
bun run preflight -- --backend backend/.env.production --frontend .env.production
```

The check exits non-zero while any blocker is missing and prints nothing from secret values.

---

## 1. MySQL

1. Create a managed MySQL 8 database (schema `products_manager`, user `sohofi_shop`).
2. The API runs its **versioned migrations on start-up** (`backend/shop/migrations.js`, recorded in
   `shop_schema_migrations`): the seven `shop_*` tables are created on first boot and each later
   migration runs exactly once. `backend/schema/shop-checkout.sql` has the same DDL for manual setup.
3. The catalogue comes from the `products`, `categories` and `sales` tables owned by the
   **Products Manager** app (a separate repository). Point it at the same database, or create
   the tables and load the snapshot once:

   ```bash
   cd backend
   npm run seed -- --force     # creates products/categories/sales from public/catalog.json
   ```

   Without an admin app, price and stock changes are SQL edits (or re-run the seed).
4. Remote hosts need TLS: set `DB_TLS=1` in the API env. Never commit credentials.

## 2. API service

```bash
docker build -t sohofi-api ./backend
docker run --env-file backend/.env.production -p 5001:5001 sohofi-api
```

On a platform, deploy `backend/` (build context) with `backend/Dockerfile`; expose port `5001`
and set the health check to `GET /health` (it answers 503 when MySQL is unreachable). The image
runs `node server.js` as the unprivileged `node` user and already ships `scripts/staff-user.js`.

Required environment (see `backend/.env.example` for every option):

| Variable | Value |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | managed MySQL connection |
| `DB_TLS` | `1` for any non-loopback host |
| `PORT` | usually set by the platform (defaults to 5001) |
| `SHOP_AUTH_SECRET` | `openssl rand -hex 32` — customer accounts (503 when missing/too short) |
| `SHOP_STAFF_SECRET` | a different `openssl rand -hex 32` — the `/equipe` back office |
| `SHOP_STOREFRONT_URL` | public storefront URL, no trailing slash (reset/verification links) |
| `SHOP_ALLOWED_ORIGINS` | public storefront origin(s), comma-separated |
| `TRUST_PROXY` | `1` when behind the platform's proxy so rate limits see real IPs |
| `RESEND_API_KEY`, `SHOP_EMAIL_FROM` | Resend sender, e.g. `SOHOFI BRICO <no-reply@you-domain.ma>` |
| `SHOP_WHATSAPP_WEBHOOK_URL` | optional relay for phone codes and receipts |
| `SHOP_STAFF_ALERT_EMAIL` | inbox(es) alerted for every new order (comma-separated) |
| `SHOP_STAFF_ALERT_WHATSAPP` | WhatsApp number(s) alerted for every new order |
| `SHOP_UPLOADS_DIR` | absolute path to the product image folder (if served by this API) |

`SHOP_AUTO_CANCEL_PENDING` stays `0`: an expired stock hold releases its units but keeps the
order `pending` in `/equipe` so staff can still confirm it (stock is re-checked at that moment).
Set it to `1` only if you really want the old behaviour of cancelling unconfirmed orders.

Create the first staff account (on the host or `docker exec`):

```bash
cd backend && node scripts/staff-user.js add you@you-domain.ma "Your Name" --role manager
# prints a generated password once — store it safely
```

Optional promo codes (no admin screen yet — a CLI, run on the host):

```bash
node scripts/promo.js add BIENVENUE10 percent 10 --min 200 --max-uses 500
node scripts/promo.js list
```

Set `SHOP_DELIVERY_ESTIMATE` / `SHOP_DELIVERY_ESTIMATE_AR` for the “délai de livraison” line shown
before checkout. Back-in-stock alerts ride the same 30-second worker and only send once a message
channel is configured above.

## 3. Product images

1,740 of 2,697 products reference `/uploads/...` paths. Either mount/mirror the uploads folder at
`SHOP_UPLOADS_DIR` (the API serves it under `/uploads`), or set `VITE_SHOP_IMAGE_BASE` to the
origin that already serves those files. The API tells the storefront whether its folder exists
(`settings.images_available`, also shown as `uploads` on `/health`): when it does not, product
cards render their shelf-label tile without requesting any photo, so nothing 404s or flickers.
`SHOP_IMAGES_AVAILABLE=0|1` overrides the automatic detection.

## 4. Storefront (Netlify)

Set these in Netlify (or `.env.production`) — Vite bakes `VITE_*` at build time, so a change needs
a new build:

```bash
VITE_SHOP_API_URL=https://api.you-domain.ma     # absolute; "/shop-api" only exists in dev
VITE_SHOP_IMAGE_BASE=                           # only if images live elsewhere
VITE_SHOP_WHATSAPP=2126XXXXXXXX
VITE_SHOP_BRAND=SOHOFI BRICO
VITE_SHOP_LEGAL_NAME=...
VITE_SHOP_LEGAL_FORM=...
VITE_SHOP_CAPITAL=...
VITE_SHOP_DIRECTOR=...
VITE_SHOP_ADDRESS=...
VITE_SHOP_CITY=Casablanca
VITE_SHOP_CITY_AR=الدار البيضاء
VITE_SHOP_RC=...
VITE_SHOP_ICE=...
VITE_SHOP_TAX_ID=...
VITE_SHOP_PATENTE=...
VITE_SHOP_CNDP=...
VITE_SHOP_PHONE=...
VITE_SHOP_EMAIL=...
VITE_SHOP_HOURS=Lun–Ven|الإثنين–الجمعة|08:00–19:00;Sam|السبت|08:00–13:00;Dim|الأحد|fermé
VITE_SHOP_FOUNDED=1998
VITE_SHOP_MAP_QUERY=...
```

Build and publish: `bun run build` → `dist/` (`netlify.toml` already sets the build command,
SPA fallback and security/cache headers). Deploy from the Same deploy button or Netlify CLI.

Regenerate the crawl files with the production origin before publishing:

```bash
SITE_URL=https://you-domain.ma bun run sitemap      # writes public/sitemap.xml + public/robots.txt
```

Then update the API env with the real storefront URL (`SHOP_STOREFRONT_URL`,
`SHOP_ALLOWED_ORIGINS`) and restart it, otherwise CORS blocks the storefront.

## 5. Message providers

- **Resend**: verify the sending domain, then set `RESEND_API_KEY` + `SHOP_EMAIL_FROM`. Without
  it, verification links, password resets and order messages only reach the API log.
- **WhatsApp**: any relay that accepts `POST {kind, to:"+2126…", phone, text, site, …}` works
  (Cloud API template, 360dialog, Twilio, Make/Zapier). Set `SHOP_WHATSAPP_WEBHOOK_URL`.
- **Staff alerts** go through the same channels: set `SHOP_STAFF_ALERT_EMAIL` and/or
  `SHOP_STAFF_ALERT_WHATSAPP`. The alert is always written to the log (`[nouvelle commande] …`).

## 6. Launch smoke test

```bash
curl -s https://api.you-domain.ma/health
# {"ok":true,...,"accounts":true,"staff":true,"email":true,"staff_alerts":1,"auto_cancel_pending":false}
```

Then, in the browser on the public URL:

1. Place a guest order → receipt shows, customer receives the "nous avons bien reçu votre commande"
   message, the team inbox/WhatsApp gets the new-order alert.
2. Wait past the hold window (`SHOP_RESERVATION_MINUTES`, 15 min) → order is still `pending`,
   its units are on sale again.
3. Staff sign in at `/equipe`, confirm the order (stock is re-reserved), ship, deliver → check the
   stock dropped by the ordered quantities and the customer got each update.
4. Customer cancel while pending → units return immediately, 409 afterwards.
5. Sign up, verify e-mail via the link, request a password reset, sign in on a second browser.
6. `https://you-domain.ma/robots.txt` and `/sitemap.xml` resolve; an unknown route shows the 404 page.

## Operational notes

- **CI**: the pipeline is kept in `ci/github-actions-ci.yml` (not `.github/workflows/` yet, because the
  committing token lacks the GitHub `workflow` scope). To activate it: `mkdir -p .github/workflows &&
  git mv ci/github-actions-ci.yml .github/workflows/ci.yml`, then push with a token that has the
  workflow scope (`gh auth refresh -h github.com -s workflow`) or paste the file in the GitHub web UI.
  It runs `tsc --noEmit` + `biome lint` + the production build, the API unit tests, and the two MySQL
  suites (`SHOP_TEST_MYSQL_URL` / `SHOP_ACCOUNT_TEST_MYSQL_URL`) against a disposable `mysql:8.4` service.
- **Migrations**: add a `{id, up(pool)}` entry to `MIGRATIONS` in `backend/shop/migrations.js`; it is
  applied once and recorded, and a failed migration is retried on the next start.
- **Rate limits** are per API process, in memory. Run one API replica, or move limits to a shared
  store before scaling out.
- **Backups**: managed MySQL snapshots plus your own copies; there is no export tooling yet.
- **Logs**: one JSON line per request (`LOG_REQUESTS=0` turns it off); `/health` is never logged.
- **Staff pins**: `/equipe` is not linked from the storefront chrome and is disallowed in
  `robots.txt`; it still needs `SHOP_STAFF_SECRET` and real accounts.
- **Before launch** fill every legal identifier (RC, ICE 15 digits, IF, patente, CNDP) — those
  pages deliberately show a visible "à compléter" blank while values are missing.
