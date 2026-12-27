# SOHOFIBRICO — Storefront

French/Arabic RTL customer storefront, separate from the internal manager interfaces. Built with React, TypeScript, and Vite; its dedicated commerce API is an Express/MySQL service under `backend/`.

## Features

- Home page with product categories, real catalogue best-sellers, and delivery/pickup information.
- Searchable, filterable catalogue with category, maximum-price, in-stock, and sort controls; active filters are reflected in the URL.
- Product detail pages with quantity selection, related products, cart actions, and an optional WhatsApp product link.
- Persistent local cart, cash-on-delivery checkout for delivery or pickup, server-verified price/stock totals, and order confirmation.
- Order-status lookup using the order number and customer phone; recent order numbers are kept in this browser only.
- Customer accounts: sign-in and sign-up pages (`/connexion`, `/inscription`), a persistent session, an account drawer in the header with sign-out, a password-reset link flow (`/mot-de-passe-oublie` → `/reinitialiser-mot-de-passe?token=…`), **Mes commandes** on `/commandes` listing the account's own orders, and a checkout that reuses the signed-in profile instead of asking for it again.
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

### Dedicated e-commerce API

The storefront API is independent of the manager web UI and runs from `backend/` on port **5001** by default, separate from the product manager API on port 5000. Set its MySQL `DB_*` variables using `backend/.env.example`, then run:

```bash
cd backend
npm install
npm run dev
```

It reads the existing product/category tables from the configured database (default schema `products_manager`) and provisions `shop_orders`, `shop_order_items`, `shop_stock_reservations`, `shop_customers`, and `shop_password_resets`. The same DDL is available in [`backend/schema/shop-checkout.sql`](backend/schema/shop-checkout.sql) for manual schema setup; it does not create the Products Manager `products`, `categories`, or `sales` tables. It exposes `GET /health`, `GET /api/shop/catalog`, `POST /api/shop/orders`, `GET /api/shop/orders/:orderNumber?phone=...`, `GET /api/shop/orders` (signed-in shopper's own orders), `POST /api/shop/auth/signup`, `POST /api/shop/auth/login`, `GET /api/shop/auth/me`, `POST /api/shop/auth/logout`, `POST /api/shop/auth/forgot`, and `POST /api/shop/auth/reset`. Configure `SHOP_ALLOWED_ORIGINS` with the storefront origin(s); set `SHOP_UPLOADS_DIR` if product images are not in the default manager upload folder. Keep database credentials only in the API service environment.

MySQL 8.4 authenticates with `caching_sha2_password`. The API lets the driver fetch the server's RSA key only for loopback hosts (`127.0.0.1`, `localhost`, `::1`); set `DB_TLS=1` to connect to any other host over TLS.

### Customer accounts

Sign-up and sign-in use the primitives in [`backend/shop/authCore.js`](backend/shop/authCore.js): scrypt password hashes and HMAC-SHA256 bearer tokens (30-day lifetime). Configure `SHOP_AUTH_SECRET` (at least 32 characters, e.g. `openssl rand -hex 32`) in `backend/.env`; without it the `/api/shop/auth/*` routes answer `503` and the storefront pages show an offline notice with the submit button disabled.

The API returns `{success, token, user}` on sign-up (`201`) and sign-in; `user` never includes the password hash. E-mails are stored lower-case and unique. Sign-in attempts are rate limited per IP and e-mail (10 per 10 minutes, cleared on success); sign-up allows 7 per IP per 10 minutes. `GET /api/shop/auth/me` validates the bearer token against the account's `token_version`; `POST /api/shop/auth/logout` bumps that version, which revokes every token issued to the account before the sign-out, so signing out on one device signs the account out everywhere. The storefront keeps the token in browser storage and drops it as soon as the API reports it as invalid.

**Orders and the account.** `POST /api/shop/orders` reads the optional `Authorization: Bearer <token>`. With a valid token the order is stored with `customer_id` and the account's name / e-mail / phone become the order identity (the body's contact fields are ignored; the phone is taken from the body only when the account has none on file, which the checkout asks for). A token that no longer resolves answers `401 {code: "SESSION_EXPIRED"}` instead of quietly placing a guest order, and the checkout drops the stale session so a retry works as a guest. `GET /api/shop/orders` (bearer required) returns the up-to-50 newest orders of that account with their items, which `/commandes` renders as **Mes commandes** above the number + phone lookup that stays available for guests and older guest orders.

**Password reset (email link).** `POST /api/shop/auth/forgot {email}` always answers `{success: true, delivery}` — the same for known and unknown addresses, so the response cannot be used to discover accounts. For a real account it closes any outstanding link, stores the SHA-256 hash of a fresh 32-byte token with a UTC expiry (`SHOP_RESET_TTL_MINUTES`, 1–180, default 30) and delivers `${SHOP_STOREFRONT_URL}/reinitialiser-mot-de-passe?token=…`. Delivery goes out through `SHOP_RESET_WEBHOOK_URL` (JSON payload `{kind: "password_reset", to, link, expires_minutes, site"}` — point it at an e-mail, SMS or WhatsApp gateway); without it — or when the gateway does not answer 2xx — the link is written to the server log, which is what local development uses and what the page tells the developer about. `POST /api/shop/auth/reset {token, password}` consumes the link atomically (single use, expiry checked in database UTC time), applies the same password rules as sign-up, and bumps `token_version`, which signs the account out everywhere. Forgot requests are limited to 10 per IP per 10 minutes and 3 per e-mail per 15 minutes; reset attempts to 10 per IP per 15 minutes.

### COD stock reservations

Order creation re-reads prices and on-hand stock from MySQL. It locks the requested product rows in ascending ID order, subtracts unexpired reservations, and inserts the pending order, line items, and stock holds in one transaction. A hold expires after `SHOP_RESERVATION_MINUTES` (default 15; allowed range 1–120). Expiry comparisons use UTC database time. A cleanup worker runs at startup and every 30 seconds; the checkout query excludes expired holds even if cleanup is delayed.

Reservations do not decrement `products.remaining_stock`. The public catalogue and the product-manager availability, single-sale, batch-sale, and integration stock-subtraction routes calculate free-to-sell stock as on-hand stock minus active holds. The reservation transaction requires InnoDB tables and MySQL support for `SKIP LOCKED` (MySQL 8+).

The staff workflow is still incomplete. There is no online-order queue or order-to-till operation that consumes a matching hold. A regular till sale cannot use units held for a COD order, and the till controller still processes a ticket line by line instead of using the batch transaction. Before production, add an authenticated staff action to confirm, cancel, or convert a web order to a till sale; conversion must consume its hold exactly once and post the sale atomically. Guard direct inventory edits against held quantities or require an audited override. Checkout, live catalogue, and tracking require a reachable API and MySQL database.

### MySQL checkout integration and concurrency tests

The opt-in `backend/test/shopRoutes.mysql.test.js` suite runs the Express checkout routes against InnoDB tables. It checks authoritative catalogue refresh, order and reservation creation, idempotent replay, quote-change rejection, two simultaneous reservations for the last unit, and transaction rollback after an injected hold-write failure. MariaDB is usable as a local MySQL-compatible test engine; production MySQL 8 behavior still needs its own verification.

`backend/test/authRoutes.test.js` runs with the default `npm test` (no database needed): it drives the account routes against an in-memory pool and covers validation, password hashing, duplicate e-mails, wrong-password parity, token tampering, sign-out revocation, login rate limiting, the `503` behaviour without `SHOP_AUTH_SECRET`, and the whole reset flow (generic answers, hashed tokens, single use, expiry, older links closed, session revocation, webhook delivery through a local gateway, and the console fallback when the gateway fails).

The MySQL suites need two disposable schemas: `sohofi_checkout_test` for the checkout suite and `sohofi_account_test` for the account flow (`local-mysql.sh start` creates both). Grant a test-only account access to those schemas, then run this from `backend/`:

```bash
export SHOP_TEST_MYSQL_URL='mysql://test_user:test_password@127.0.0.1:3306/sohofi_checkout_test'
export SHOP_ACCOUNT_TEST_MYSQL_URL='mysql://test_user:test_password@127.0.0.1:3306/sohofi_account_test'
bun run test:mysql
```

Both suites drop and recreate their own tables, refuse any other database name, and run strictly one after the other (`--test-concurrency=1`). Never point them at a development or production database. The ordinary `npm test` suite skips them when their variables are unset. The account suite walks sign-up → order with the session → guest order → **my orders** → password reset link → session revocation → new password → sign-out, against real InnoDB tables.

Build with `bun run build` (or `npm run build`). The static host must serve `index.html` as a fallback for `/catalogue`, `/commandes`, and `/produit/:id` routes. Deploy the `backend/` API separately as a persistent Node service, configure MySQL and the public API origin, and then build the frontend. Regenerate `public/catalog.json` before publishing a fresh static catalogue. No website has been published or made permanent as part of this work.
