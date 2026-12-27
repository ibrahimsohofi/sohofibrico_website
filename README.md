# SOHOFIBRICO — Storefront

French/Arabic RTL customer storefront, separate from the internal manager interfaces. Built with React, TypeScript, and Vite; its dedicated commerce API is an Express/MySQL service under `backend/`.

## Features

- Home page with product categories, real catalogue best-sellers, and delivery/pickup information.
- Searchable, filterable catalogue with category, maximum-price, in-stock, and sort controls; active filters are reflected in the URL.
- Product detail pages with quantity selection, related products, cart actions, and an optional WhatsApp product link.
- Persistent local cart, cash-on-delivery checkout for delivery or pickup, server-verified price/stock totals, and order confirmation.
- Order-status lookup using the order number and customer phone; recent order numbers are kept in this browser only.
- Self-service cancellation: while an order is still `pending`, its receipt offers **Annuler la commande** (inline confirmation, stock released at once) and **Imprimer le reçu** for a clean print of the slip alone. A render error anywhere under the shop shows a bilingual recovery screen (error boundary) instead of a blank page.
- Customer accounts: sign-in and sign-up pages (`/connexion`, `/inscription`), a persistent session, an account drawer in the header with sign-out, a password-reset link flow (`/mot-de-passe-oublie` → `/reinitialiser-mot-de-passe?token=…`), **Mes commandes** on `/commandes` listing the account's own orders, and a checkout that reuses the signed-in profile instead of asking for it again.
- Contact verification: sign-up sends an e-mail link (`/verification?token=…`) and, with a phone, a WhatsApp code; confirming either one marks that detail verified and attaches the guest orders that carry it. The account pages show a **Vérifiez vos coordonnées** panel with resend / code-entry controls.
- Staff back office at `/equipe` (lazy-loaded chunk, no link from the shopper chrome): staff sign-in, the online-order queue with **search by order number, phone, customer name or e-mail**, status filters and hold countdowns, order detail with items, contact, address and audit trail, confirm / ship / deliver / cancel / internal-note actions, and a report of the customer message sent for each status change.
- French and Arabic language switch, RTL layout, mobile styling, light and system-dark themes.

## Local use

Install dependencies from this directory with Bun (`bun install`) or npm (`npm install`). Start Vite on **http://localhost:5176**:

```bash
bun run dev
```

The default catalogue comes from `public/catalog.json` and supports read-only browsing. Regenerate it from the SQL snapshot in the repository root using:

```bash
bun run catalog
```

The script also accepts a mysqldump file (`bun run catalog -- --from-sql /path/to/products.sql`) or a live products API (`bun run catalog -- --from-api http://localhost:5000`).

To run the storefront against the live API locally, start MySQL and seed it from the same snapshot:

```bash
bash backend/scripts/local-mysql.sh install   # once: downloads MySQL 8.4 into ~/.cache/sohofi-mysql
bash backend/scripts/local-mysql.sh start     # starts it, creates products_manager + the two test schemas
cd backend && bun run seed                   # loads public/catalog.json into products/categories/sales
bun run dev                                  # API on :5001
```

Then set `VITE_SHOP_API_URL=/shop-api` in the root `.env` (Vite proxies `/shop-api` to port 5001, so the browser stays same-origin) and restart the Vite dev server. Leave it blank to keep the static catalogue-only preview. `bun run seed:force` replaces previously seeded rows.

## Live checkout and deployment

Copy `.env.example` to `.env` and set:

- `VITE_SHOP_API_URL` — public origin of the standalone storefront API (for example, `https://api.example.com`). Required for live catalogue updates, placing orders, and order lookup; leave blank for static catalogue-only browsing.
- `VITE_SHOP_IMAGE_BASE` — origin serving product `/uploads` images; defaults to the API origin.
- `VITE_SHOP_WHATSAPP` — shop's international phone digits, without `+`; leave blank to hide the WhatsApp link.

Shop identity for the Contact, About and legal pages is read from `src/lib/shopInfo.ts`, which takes every value from `VITE_SHOP_*` variables so the real company details can be set per build without touching the code (the full list is in [`.env.example`](.env.example)): `VITE_SHOP_LEGAL_NAME`, `VITE_SHOP_LEGAL_FORM`, `VITE_SHOP_CAPITAL`, `VITE_SHOP_DIRECTOR`, `VITE_SHOP_ADDRESS`, `VITE_SHOP_CITY` / `VITE_SHOP_CITY_AR`, `VITE_SHOP_RC`, `VITE_SHOP_ICE`, `VITE_SHOP_TAX_ID`, `VITE_SHOP_PATENTE`, `VITE_SHOP_CNDP`, `VITE_SHOP_PHONE`, `VITE_SHOP_EMAIL` and `VITE_SHOP_MAP_QUERY` (defaults to brand, address, city). Leave a value empty and the page shows a visible **à compléter / يُستكمل** blank instead of silently hiding the field — so launch with a build that sets the real RC, ICE, IF, patente, CNDP, address and phone.

### Dedicated e-commerce API

The storefront API is independent of the manager web UI and runs from `backend/` on port **5001** by default, separate from the product manager API on port 5000. Set its MySQL `DB_*` variables using `backend/.env.example`, then run:

```bash
cd backend
npm install
npm run dev
```

It reads the existing product/category tables from the configured database (default schema `products_manager`) and provisions `shop_orders`, `shop_order_items`, `shop_stock_reservations`, `shop_order_events`, `shop_customers`, `shop_password_resets`, and `shop_staff_users`. The same DDL is available in [`backend/schema/shop-checkout.sql`](backend/schema/shop-checkout.sql) for manual schema setup; it does not create the Products Manager `products`, `categories`, or `sales` tables. It exposes `GET /health`, `GET /api/shop/catalog`, `POST /api/shop/orders`, `GET /api/shop/orders/:orderNumber?phone=...`, `POST /api/shop/orders/:orderNumber/cancel` (customer cancels their own pending order), `GET /api/shop/orders` (signed-in shopper's own orders), `POST /api/shop/auth/signup`, `POST /api/shop/auth/login`, `GET /api/shop/auth/me`, `POST /api/shop/auth/logout`, `POST /api/shop/auth/forgot`, `POST /api/shop/auth/reset`, and the staff routes under `/api/staff/*`. Configure `SHOP_ALLOWED_ORIGINS` with the storefront origin(s); set `SHOP_UPLOADS_DIR` if product images are not in the default manager upload folder. Keep database credentials only in the API service environment.

MySQL 8.4 authenticates with `caching_sha2_password`. The API lets the driver fetch the server's RSA key only for loopback hosts (`127.0.0.1`, `localhost`, `::1`); set `DB_TLS=1` to connect to any other host over TLS.

### Customer accounts

Sign-up and sign-in use the primitives in [`backend/shop/authCore.js`](backend/shop/authCore.js): scrypt password hashes and HMAC-SHA256 bearer tokens (30-day lifetime). Configure `SHOP_AUTH_SECRET` (at least 32 characters, e.g. `openssl rand -hex 32`) in `backend/.env`; without it the `/api/shop/auth/*` routes answer `503` and the storefront pages show an offline notice with the submit button disabled.

The API returns `{success, token, user}` on sign-up (`201`) and sign-in; `user` never includes the password hash. E-mails are stored lower-case and unique. Sign-in attempts are rate limited per IP and e-mail (10 per 10 minutes, cleared on success); sign-up allows 7 per IP per 10 minutes. `GET /api/shop/auth/me` validates the bearer token against the account's `token_version`; `POST /api/shop/auth/logout` bumps that version, which revokes every token issued to the account before the sign-out, so signing out on one device signs the account out everywhere. The storefront keeps the token in browser storage and drops it as soon as the API reports it as invalid.

**Orders and the account.** `POST /api/shop/orders` reads the optional `Authorization: Bearer <token>`. With a valid token the order is stored with `customer_id` and the account's name / e-mail / phone become the order identity (the body's contact fields are ignored; the phone is taken from the body only when the account has none on file, which the checkout asks for). A token that no longer resolves answers `401 {code: "SESSION_EXPIRED"}` instead of quietly placing a guest order, and the checkout drops the stale session so a retry works as a guest. `GET /api/shop/orders` (bearer required) returns the up-to-50 newest orders of that account with their items, which `/commandes` renders as **Mes commandes** above the number + phone lookup that stays available for guests and older guest orders. A signed-in shopper with no orders yet sees the empty state (and a "Suivre par numéro" link) instead of the lookup form; guests see a **Se connecter** call-to-action above the lookup form.

**Customer cancellation.** `POST /api/shop/orders/:orderNumber/cancel` lets the shopper cancel their own order while it is still `pending`: the order row is locked `FOR UPDATE`, its `reserved` holds are marked `released` (units return to sale immediately, even if the expiry worker has not run), the status becomes `cancelled`, `reservation_expires_at` is cleared and a `cancelled` event notes who cancelled it (`Annulée par le client (compte)` or `(numéro de commande)`). Ownership: a signed-in shopper is identified by their bearer token; a guest sends `{phone}` and must match the phone the order was placed with. An order attached to another account stays invisible (`404`), and an unclaimed guest order can still be cancelled with its phone while signed in (e.g. an order placed before creating the account). Non-pending orders answer `409 {code: "NOT_CANCELLABLE", error}` (`confirmée`, `expédiée`, `livrée` or `déjà annulée`), unknown or foreign orders answer `404`, a missing guest phone answers `400`, and the route is limited to 10 attempts per IP per 10 minutes. A successful cancellation sends the `cancelled` customer message on every configured channel (recorded as `notified` events, like a staff cancellation), and the storefront patches the receipt in place without a re-fetch.

**Contact verification, and claiming guest orders with it.** A new account starts unverified (`email_verified: false`, `phone_verified: false`). Sign-up itself claims nothing: it sends an e-mail verification link (`${SHOP_STOREFRONT_URL}/verification?token=…`, 30 minutes) and, when a phone was given, a 6-digit code (WhatsApp gateway, or the server log in development). `POST /api/shop/auth/verify/send {channel}` (bearer, 5 per 15 min per account + channel) re-sends on that channel and closes the previous token. `POST /api/shop/auth/verify/confirm {token, channel?}` confirms a link token or code with no session (the token is the proof), sets `email_verified_at` / `phone_verified_at`, and returns `claimed_orders`. Only confirmed channels are used: `claimGuestOrders` attaches unlinked orders (`customer_id IS NULL`) whose `customer_email` matches a **verified** e-mail, or whose `customer_phone` matches a **verified** phone. Confirming the e-mail therefore claims the e-mail-matched orders and leaves the phone-matched ones waiting for the code. Tokens and codes are stored as SHA-256 hashes (`shop_verifications`), are single-use, and expire in 30 minutes. In the storefront, `/verification?token=…` lands the e-mail link (success shows how many orders were attached), and the account pages (`/connexion`, `/commandes`) show a **Vérifiez vos coordonnées** panel with the verification state and the resend / code-entry controls.

**Password reset (email link).** `POST /api/shop/auth/forgot {email}` always answers `{success: true, delivery}` — the same for known and unknown addresses, so the response cannot be used to discover accounts. For a real account it closes any outstanding link, stores the SHA-256 hash of a fresh 32-byte token with a UTC expiry (`SHOP_RESET_TTL_MINUTES`, 1–180, default 30) and delivers `${SHOP_STOREFRONT_URL}/reinitialiser-mot-de-passe?token=…`. The link leaves the API through the first configured channel (see *Customer messages* below): **Resend e-mail** (`delivery: "email"`), the **`SHOP_RESET_WEBHOOK_URL` gateway** (`"webhook"`), or the **server log** (`"console"`, development only — the reset page says so).

`POST /api/shop/auth/reset {token, password}` consumes the link atomically (single use, expiry checked in database UTC time), applies the same password rules as sign-up, and bumps `token_version`, which signs the account out everywhere. Forgot requests are limited to 10 per IP per 10 minutes and 3 per e-mail per 15 minutes; reset attempts to 10 per IP per 15 minutes.

### Customer messages (e-mail, WhatsApp)

One module, [`backend/shop/notify.js`](backend/shop/notify.js), sends everything the shop says to a customer. Channels are optional and independent:

- **E-mail — Resend.** Set `RESEND_API_KEY` and `SHOP_EMAIL_FROM` (a verified sender, e.g. `SOHOFI BRICO <no-reply@sohofi.ma>`). The API posts to `https://api.resend.com/emails` itself (`RESEND_API_BASE` overrides the endpoint for a proxy or a test stub). Used for password-reset links, e-mail verification links, and order-status updates. `SHOP_RESET_FROM` is still accepted as a fallback sender name.
- **WhatsApp — gateway webhook.** Set `SHOP_WHATSAPP_WEBHOOK_URL`; the API POSTs `{kind, to: "+2126…", phone, text, site, ...}` where `kind` is `verification_code` or `order_status` (with `order_number`, `status`, `language`). Any relay that turns that JSON into a WhatsApp message fits: Cloud API template, 360dialog, Twilio, or an automation.
- **Server log.** With neither set — or when a provider fails — the message text is written to the API log and the response reports `console`, so development works without accounts and nothing is silently lost.

Two messages go out the moment an order is placed: the customer receives a **“nous avons bien reçu votre commande”** confirmation (e-mail and/or WhatsApp, in the order's language), and the shop team receives a **new-order alert** on `SHOP_STAFF_ALERT_EMAIL` inboxes and/or `SHOP_STAFF_ALERT_WHATSAPP` numbers (order number, customer, contact, items, notes and an `/equipe` link). The alert is always written to the API log as `[nouvelle commande] …`, so an order is never silently missed when no provider is configured. Both run after the HTTP response is sent and are recorded as `notified` audit events (`Alerte équipe — …` for the team copy).

Order-status updates are sent when staff **confirm, ship, deliver or cancel** an order (not for internal notes). The message is written in the order's language (French or Arabic), carries the order number, total, delivery address or pickup note, and a link to `/commandes`. Every attempt is recorded on the order as a `notified` audit event (`E-mail envoyé au client (…)` / `WhatsApp NON envoyé (…)`), and the staff response lists the outcomes so the back office shows what actually went out. Delivery happens after the status change is committed, so a failing provider never blocks or undoes the action.

### Staff back office (`/equipe`)

Staff accounts live in `shop_staff_users` and are only created from the command line (no self-service sign-up):

```bash
cd backend
node scripts/staff-user.js add boss@sohofi.ma "Boss One" --role manager   # prints a generated password once
node scripts/staff-user.js list
node scripts/staff-user.js passwd boss@sohofi.ma
node scripts/staff-user.js disable boss@sohofi.ma   # / enable
```

Staff sign in at `/equipe` with e-mail + password. Tokens are HMAC-SHA256 with `typ: "staff"`, signed with `SHOP_STAFF_SECRET` (32+ characters, separate from `SHOP_AUTH_SECRET`, so a customer token is never accepted as a staff token and vice versa) and last 12 hours. Signing out, changing a password, or disabling the account bumps `token_version` and revokes every existing staff session. Login is rate limited to 10 attempts per 15 minutes per IP + e-mail; `/api/staff/*` answers `503` until `SHOP_STAFF_SECRET` is set.

The queue (`GET /api/staff/orders?status=queue|all|pending|confirmed|shipped|delivered|cancelled&limit=&q=`) lists pending, confirmed and shipped orders oldest-first with per-status counts. `q` searches **order number, customer name, e-mail and phone** (case-insensitive `LIKE`, wildcards escaped, phone matched on digits so `06 12 34 56 78`, `+212612345678` and `612345678` all hit): on the `queue` tab a search spans every status (newest first) and the response reports `query` and `matched`; on a status tab it stays inside that status. `GET /api/staff/orders/:number` returns the items, customer contact, delivery address, notes and the full audit trail. Actions are `POST /api/staff/orders/:number/confirm|ship|deliver|cancel|note` with an optional `{note}`; status actions also return `notifications: [{channel, ok, to, reason?}]`:

- **confirm** (pending → confirmed) freezes the stock hold: the reservation expiry is pushed to `9999-12-31` and `reservation_expires_at` cleared, so the expiry worker can no longer cancel the order and stock stays reserved as long as the order is live. Confirming a hold that already lapsed is refused with `409 HOLD_EXPIRED`.
- **ship** (confirmed → shipped). Shipped orders keep holding their stock.
- **deliver** (confirmed or shipped → delivered) is the point where the units leave the shelf: the order's lines are locked in ascending product order, subtracted from `products.remaining_stock` with `GREATEST(0, …)`, and the holds become `consumed`. The catalogue cache is cleared, so the storefront shows the new stock immediately.
- **cancel** (pending or confirmed → cancelled) marks the holds `released` (units return to sale) and clears the reservation expiry; shipped or delivered orders cannot be cancelled.
- **note** appends an internal note to the audit trail without changing the status.

Every transition writes a `shop_order_events` row (`created`, `confirmed`, `shipped`, `delivered`, `cancelled`, `expired` from the expiry worker, `note`) with the acting staff member's id and name, so the history stays readable even if an account is later removed. A regular till sale still cannot consume a web-order hold (that remains a Products Manager concern), so delivering here is the storefront's own stock-out step.

### COD stock reservations

Order creation re-reads prices and on-hand stock from MySQL. It locks the requested product rows in ascending ID order, subtracts unexpired reservations, and inserts the pending order, line items, and stock holds in one transaction. A hold expires after `SHOP_RESERVATION_MINUTES` (default 15; allowed range 1–120). Expiry comparisons use UTC database time. A cleanup worker runs at startup and every 30 seconds; the checkout query excludes expired holds even if cleanup is delayed. When a hold lapses, its units go back on sale but the order **stays `pending`** so the team can still act on it: confirming it from `/equipe` re-checks availability under row locks and re-acquires the holds at once (`409 STOCK_GONE` with the missing lines when the stock is gone). Set `SHOP_AUTO_CANCEL_PENDING=1` to restore the older behaviour where the worker cancels the order itself.

Reservations do not decrement `products.remaining_stock`. The public catalogue and the product-manager availability, single-sale, batch-sale, and integration stock-subtraction routes calculate free-to-sell stock as on-hand stock minus active holds. The reservation transaction requires InnoDB tables and MySQL support for `SKIP LOCKED` (MySQL 8+).

The staff workflow is still incomplete. There is no online-order queue or order-to-till operation that consumes a matching hold. A regular till sale cannot use units held for a COD order, and the till controller still processes a ticket line by line instead of using the batch transaction. Before production, add an authenticated staff action to confirm, cancel, or convert a web order to a till sale; conversion must consume its hold exactly once and post the sale atomically. Guard direct inventory edits against held quantities or require an audited override. Checkout, live catalogue, and tracking require a reachable API and MySQL database.

### MySQL checkout integration and concurrency tests

The opt-in `backend/test/shopRoutes.mysql.test.js` suite runs the Express checkout routes against InnoDB tables. It checks authoritative catalogue refresh, order and reservation creation, idempotent replay, quote-change rejection, two simultaneous reservations for the last unit, and transaction rollback after an injected hold-write failure. MariaDB is usable as a local MySQL-compatible test engine; production MySQL 8 behavior still needs its own verification.

`backend/test/authRoutes.test.js` runs with the default `npm test` (no database needed): it drives the account routes against an in-memory pool and covers validation, password hashing, duplicate e-mails, wrong-password parity, token tampering, sign-out revocation, login rate limiting, the `503` behaviour without `SHOP_AUTH_SECRET`, the whole reset flow (generic answers, hashed tokens, single use, expiry, older links closed, session revocation, e-mail delivery through a stubbed Resend endpoint, webhook delivery through a local gateway, fallbacks when a channel fails), and contact verification (sign-up sends both messages, nothing is claimed until a channel is proven, confirming the e-mail claims only e-mail matches, the code claims phone matches, resend closes the previous token, wrong/expired/replayed tokens are refused, per-account rate limiting). `backend/test/staffAuth.test.js` covers the staff helpers: secret minimum, e-mail/password/creation validation, token role separation, revocation on sign-out or password change, and disabled accounts. `backend/test/notify.test.js` covers the messaging module against local HTTP stubs: channel configuration, E.164 conversion, French/Arabic copy per status, the Resend and WhatsApp payloads, fan-out per available contact, failure reporting, and the audit notes.

The MySQL suites need two disposable schemas: `sohofi_checkout_test` for the checkout suite and `sohofi_account_test` for the account flow (`local-mysql.sh start` creates both). Grant a test-only account access to those schemas, then run this from `backend/`:

```bash
export SHOP_TEST_MYSQL_URL='mysql://test_user:test_password@127.0.0.1:3306/sohofi_checkout_test'
export SHOP_ACCOUNT_TEST_MYSQL_URL='mysql://test_user:test_password@127.0.0.1:3306/sohofi_account_test'
bun run test:mysql
```

Both suites drop and recreate their own tables, refuse any other database name, and run strictly one after the other (`--test-concurrency=1`). Never point them at a development or production database. The ordinary `npm test` suite skips them when their variables are unset. The account suite walks sign-up → order with the session → guest order → **my orders** → password reset link → session revocation → new password → sign-out, then (with `SHOP_STAFF_SECRET` set by the test) the staff queue: confirm → ship → deliver with the on-hand stock decrement, cancel with hold release, refusing to cancel a delivered order, the audit trail, queue filters/counts, internal notes, staff sign-out, disabled accounts, and finally a guest order claimed by a sign-up.

Build with `bun run build` (or `npm run build`). The static host must serve `index.html` as a fallback for `/catalogue`, `/commandes`, and `/produit/:id` routes. Deploy the `backend/` API separately as a persistent Node service, configure MySQL and the public API origin, and then build the frontend. Regenerate `public/catalog.json` before publishing a fresh static catalogue.

### Promo codes, back-in-stock alerts and delivery estimate

**Promo codes** live in `shop_promos` (migration 0004) and are managed from the command line:

```bash
cd backend
node scripts/promo.js add BIENVENUE10 percent 10 --min 200 --max-uses 500
node scripts/promo.js add REMISE50 fixed 50 --until 2027-01-31
node scripts/promo.js list | disable <code> | enable <code>
```

`POST /api/shop/promo/validate {code, items, delivery_method}` prices the basket from the database and answers the discount (`PROMO_INVALID` 404, `PROMO_EXPIRED` / `PROMO_USED_UP` / `PROMO_MIN_SUBTOTAL` 409). At checkout `POST /api/shop/orders` accepts `promo_code` and an `expectedQuote.discount`; the row is locked `FOR UPDATE`, the redemption is counted in the same transaction, and `discount` / `promo_code` are stored on the order and shown on the receipt. Discounts apply to the subtotal (before delivery) and never exceed it.

**Back-in-stock alerts**: an out-of-stock product page shows “Prévenez-moi quand il revient” (`POST /api/shop/stock-alerts {product_id, email?, phone?, language?}`, table `shop_stock_alerts`, migration 0005). The 30-second worker sends the message on every configured channel as soon as the product has free-to-sell units again (one successful channel marks it sent; 3 failed passes cancel it; requests expire after 60 days). Without a provider the alerts stay pending and nothing is consumed.

**Delivery estimate**: `SHOP_DELIVERY_ESTIMATE` / `SHOP_DELIVERY_ESTIMATE_AR` are published in the catalogue settings and shown in the cart drawer and checkout summary (frontend default when empty).

### Going online

[`DEPLOYMENT.md`](DEPLOYMENT.md) is the launch runbook: managed MySQL, the API container (`backend/Dockerfile`), Netlify build variables, message providers, the first staff account and the post-launch smoke test. `.env.production.example` lists every storefront variable, and `bun run preflight` reports what is still missing before the shop can take real orders (legal identifiers, absolute API URL, secrets, message channels, staff alerts). Crawl files come from `SITE_URL=https://… bun run sitemap`.
