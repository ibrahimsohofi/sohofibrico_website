# SOHOFIBRICO Storefront — Missing Features & Code Gaps

Audit of the repository as of 2026-12-25 (commit `92357d4`). Items are grouped by priority.
File references use `path:line`.

> **Status update.** Several gaps below were closed after that audit:
> - §1.1 auto-cancel: a lapsed hold now releases its units but keeps the order `pending`; confirming from `/equipe` re-checks stock under row locks (`409 STOCK_GONE` when gone). `SHOP_AUTO_CANCEL_PENDING=1` restores the old auto-cancel.
> - §1.2 staff alerts: `SHOP_STAFF_ALERT_EMAIL` / `SHOP_STAFF_ALERT_WHATSAPP` receive a new-order alert (always logged as `[nouvelle commande] …`); the customer also gets an order-received message.
> - §1.3 staff back office: `/equipe`, staff auth, queue, transitions and audit trail are implemented.
> - §1.4 standalone schema + `scripts/seed-dev.js` exist; the API runs locally with MySQL 8.4.
> - §2: `bun run catalog` path fixed (defaults to the live API), free-delivery parity fixed, 404 page added, `react-grab` removed.
> - §7: error boundary, per-page metadata (description/OG/canonical/hreflang), Product JSON-LD, `robots.txt` and `sitemap.xml` added (`bun run sitemap`).
> - §8: `helmet` + JSON request logging added; `backend/Dockerfile`, `DEPLOYMENT.md` and `bun run preflight` cover deployment.
> - §8 migrations: versioned schema migrations (`shop_schema_migrations`, `backend/shop/migrations.js`) run on start-up instead of ad-hoc `ALTER`s; `backend/test/migrations.test.js` covers them.
> - §8 CI: `ci/github-actions-ci.yml` runs typecheck + lint + build, the API unit tests, and the MySQL suites against a `mysql:8.4` service (move to `.github/workflows/ci.yml` to activate — see DEPLOYMENT.md).
> - §1.5 photos: the API reports `settings.images_available` from whether `SHOP_UPLOADS_DIR` exists; when it does not, the storefront renders its shelf-label tiles without firing any image request (verified: 0 `/uploads` requests on a 24-card catalogue page). Serving the real folders is still a deploy setting.
>
> - §5 feature pass: promo codes (server-validated, CLI-managed, discount on receipt), back-in-stock alerts
>   (form on out-of-stock products + 30s worker), brand facet + SKU/barcode search (facets appear when the
>   catalogue has brands/SKUs — the seed data currently has none), browser wishlist (card heart, header badge,
>   catalogue “Mes favoris” filter), delivery estimate before checkout, per-page metadata.
>
> Still open: hosting the product photo folders (§1.5), real legal identifiers (§3), Arabic catalogue copy (§3),
> brand/SKU/barcode data in Products Manager (§3), message provider keys (§3), B2B quotations and customer
> groups, loyalty/volume pricing, per-city delivery zones, analytics, abandoned-cart recovery, SSR/prerendering,
> frontend test suite, shared rate-limit storage, and the Products Manager till integration (§6 note).

---

## 1. Launch blockers

### 1.1 Every online order is auto-cancelled after 15 minutes
- `backend/shop/shopRoutes.js:121-152` — the expiry worker sets any `pending` order past
  `reservation_expires_at` to `cancelled` and releases its stock hold.
- Nothing can move an order out of `pending` (no confirm endpoint, no staff UI), so **every COD order
  ends up cancelled** after `SHOP_RESERVATION_MINUTES` (default 15, max 120).
- The customer then sees "Annulée" when tracking the order.
- Fix: staff confirm action (section 6), or don't auto-cancel until staff has reviewed the order.

### 1.2 Staff are never told about new orders
- The only signal is a `console.log` line (`backend/shop/shopRoutes.js:522`).
- Missing: notification by email, WhatsApp, SMS, or a staff order queue.

### 1.3 No staff back office
- `ORDER_STATUSES` includes `confirmed`, `shipped`, `delivered` (`shopRoutes.js:13`), but there is
  no endpoint or UI to set them. See section 6 for the planned work.

### 1.4 Backend can't run on its own
- The API reads `products`, `categories`, `sales` tables owned by a separate **Products Manager**
  app that is not in this repo. `backend/schema/shop-checkout.sql` only creates the 3 `shop_*` tables.
- `server.js:84-86` refuses to start without a reachable MySQL database.
- Missing: a standalone schema for the core tables and a seed script
  (`backend/scripts/seed-dev.js`, planned) that loads `public/catalog.json`.

### 1.5 No product photos
- 1,740 of 2,697 products have an `image` path, but no images are served:
  - `VITE_SHOP_IMAGE_BASE` and `VITE_SHOP_API_URL` are empty, so `imageUrl()` returns `""`
    (`src/lib/shop.ts:83-91`).
  - `SHOP_UPLOADS_DIR` defaults to `../../products_manager/backend/uploads` (`backend/server.js:33-35`),
    a monorepo path that doesn't exist here.
- Every product currently shows the shelf-label fallback tile.

### 1.6 Static mode can have no way to order at all
- Without an API, the cart replaces checkout with a WhatsApp button (`src/components/CartDrawer.tsx:186-196`).
- `VITE_SHOP_WHATSAPP` is empty by default, so the button is hidden and the cart is a dead end.

---

## 2. Broken or incorrect code

| Issue | Location | Notes |
|---|---|---|
| `bun run catalog` crashes | `scripts/build-catalog.mjs:22` | Requires `storefront/backend/shop/catalogRules.js` (monorepo path). Should be `../backend/shop/catalogRules.js`. |
| Default SQL source missing | `scripts/build-catalog.mjs:40` | Defaults to `../databases/products_manager.sql`, which isn't in this repo. |
| Free-delivery rule differs front vs back | `src/lib/context.tsx:260-261` vs `backend/shop/catalogRules.js:93-97` | With `SHOP_FREE_DELIVERY_FROM=0` the backend means "never free", the frontend shows "free" for everything, so every order fails with `QUOTE_CHANGED`. The topbar would also show "Livraison gratuite dès 0 DH". |
| Hold expiry never shown | `src/lib/shop.ts:45-60` | The API returns `reservation_expires_at`, but the `Order` type and receipt ignore it. Customers aren't told the order will lapse. |
| No 404 route | `src/lib/shop.ts:221-228` | Any unknown path (e.g. `/abc`) silently renders the Home page. |
| Unused dependency | `package.json` | `react-grab: "latest"` is still listed (the old todo said it was removed). It's not imported anywhere. |
| Stale settings in snapshot | `public/catalog.json` | Generated 2026-12-13 by an older script, missing `reservation_minutes`. Stock numbers are from that date. |
| Monorepo leftovers in docs | `README.md`, `backend/shop/catalogRules.js:1-3`, `scripts/build-catalog.mjs:2-11` | References to `storefront/backend`, "SQL snapshot in the repository root", etc. |

---

## 3. Content and data gaps

### Catalogue (`public/catalog.json`)
- **Arabic product names: 0 / 2,697.** In Arabic mode, every product name is shown in French.
- **Descriptions: 4 / 2,697** (Arabic: 0). The product page falls back to a generic sentence.
- **Brands: 0.** No brand data, so a brand filter isn't possible yet.
- **Featured products: 0.** "Best sellers" relies only on sales counts (987 products have sales).
- **Out of stock: 549** products are listed but can't be bought.
- Category `autres` is lowercase, has 2 products and no description.

### Shop information (hard-coded or missing)
- No street address, phone number, email, opening hours or map. Location is only "Casablanca, Maroc".
- The "Visit" block shows a clock icon next to "Préparez votre commande en ligne." instead of opening
  hours (`src/pages/Home.tsx:303-309`).
- Founding year `1998` is hard-coded (`src/pages/Home.tsx:11`, plus i18n strings).
- WhatsApp is the only contact channel, and it's optional.

---

## 4. Missing pages

- [x] **Legal notice** (mentions légales) — `LegalPage` (§ mentions légales); company identifiers still to fill in `src/lib/shopInfo.ts`
- [x] **Terms of sale** (CGV): delivery, COD, returns, warranty
- [x] **Privacy policy**: the shop collects names, phones and addresses, so Moroccan law 09-08 and a
      CNDP declaration apply
- [x] **Returns and warranty policy**
- [x] **Contact page** (address, phone, hours, map, form)
- [x] **About page**
- [x] **FAQ** (delivery times, zones, COD, pickup)
- [x] **404 page** (see section 2)

---

## 5. Missing e-commerce features

### High value
- [x] Order confirmation sent to the customer (WhatsApp, SMS or email). Today they only get the on-screen receipt.
- [ ] Delivery zones: one flat fee (30 MAD) applies to all of Morocco; no per-city fees, no city list.
- [x] Customer can cancel a pending order from the tracking page (`POST /api/shop/orders/:number/cancel`, receipt button + inline confirmation).
- [x] Order history that isn't tied to one browser: recent orders are only in `localStorage`, max 10. (customer accounts + **Mes commandes**)
- [x] Printable receipt or invoice (`Imprimer le reçu` + `@media print` sheet).

### Nice to have
- [ ] "Notify me when back in stock" for the 549 out-of-stock products
- [ ] Product image gallery and zoom (once images work)
- [ ] Brand filter (needs brand data)
- [ ] Promo codes and discounts
- [ ] Wishlist / favourites
- [ ] Manual light/dark theme toggle (dark mode currently only follows the device setting)
- [ ] Catalogue "load more" position kept in the URL. Currently going back resets to the first 24.
- [ ] Online card payment, if ever wanted (COD only today, which may be intentional)

---

## 6. Staff order workflow (planned, not started)

- [ ] Schema: `shop_orders` audit columns, `shop_order_events`, `shop_staff_users`
- [ ] `shop/staffAuth.js`: scrypt password hashes, HMAC tokens, `requireStaff`, login rate limit
- [ ] `shop/staffOrders.js`: list, detail, confirm, cancel, convert to till sale, mark shipped/delivered, notes
- [ ] Converting to a till sale must consume the stock hold exactly once and record the sale atomically
- [ ] Expiry worker logs `expired` events; clear the catalogue cache after staff stock changes
- [ ] `scripts/staff-user.js` CLI (add / passwd / disable / enable / list)
- [ ] MySQL integration tests for staff flows
- [ ] Frontend `/equipe`: login, order queue, order detail, dialogs (French/Arabic, lazy-loaded)

Related gaps on the Products Manager side (separate repo, per README):
- A regular till sale can't use units held for a web order.
- The till still processes a ticket line by line, not as one transaction.
- Direct inventory edits aren't guarded against held quantities.

---

## 7. SEO, performance and reliability

- [ ] **No pre-rendering**: client-only SPA, so search engines and link previews see an empty page.
- [ ] Only `document.title` changes per page. Missing per-page meta description, Open Graph tags,
      canonical URL and `hreflang` (fr/ar).
- [ ] No `sitemap.xml` or `robots.txt`.
- [ ] No Product structured data (JSON-LD) for Google Shopping / rich results.
- [ ] Whole catalogue loaded up front: `catalog.json` is 619 KB (104 KB gzipped). The live API also
      returns all products on every request (5-second cache).
- [x] No React error boundary: one render error blanks the whole page. (`src/components/ErrorBoundary.tsx` wraps the app)
- [ ] No analytics.

---

## 8. Backend and infrastructure

- [ ] Rate limiter is in memory (`shopRoutes.js:325-337`), so it resets on restart and doesn't work across multiple instances.
- [ ] No security headers middleware (e.g. `helmet`) and no structured request logging.
- [ ] No database migration system: `ensureShopTables` runs ad-hoc `ALTER TABLE` at startup.
- [ ] No deployment config for the backend (Dockerfile, Procfile or PM2). Netlify config covers the frontend only.
- [ ] No CI (no `.github/workflows`).
- [ ] No frontend tests. Backend: 10 unit tests plus an opt-in MySQL suite.
- [ ] No order export or backup tooling.

---

## Suggested order of work

1. Stop the auto-cancel problem (1.1) and add new-order notifications (1.2).
2. Standalone schema + seed script so the backend runs locally (1.4), then wire `VITE_SHOP_API_URL`.
3. Staff workflow (section 6).
4. Product images (1.5) and the shop's contact details (section 3).
5. Legal pages and a 404 page (section 4).
6. Fix the small code issues in section 2.
7. Arabic product names and descriptions.
8. SEO and performance (section 7), then the nice-to-have features.
