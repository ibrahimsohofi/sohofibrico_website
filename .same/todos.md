# SOHOFIBRICO Storefront — Todos

## Design: "Le Comptoir"
- Industrial hardware-catalogue look: paper `#EFECE4`, ink `#0B2340`, orange `#F76B03`
- Fonts: Big Shoulders Display, Schibsted Grotesk, Spline Sans Mono; Arabic: Alexandria, IBM Plex Sans Arabic
- Products without photos get a printed shelf-label tile on a pegboard
- Dark mode follows `prefers-color-scheme` (no toggle); shelf labels and receipt stay light
- `.page-view` animates opacity only; a transform would trap the fixed `.buybar`

## Done
- Frontend redesign: thin `App.tsx` shell, all components, Home / Catalog / Product / Orders pages
- Customer accounts: `/connexion` + `/inscription` (`pages/Auth.tsx`), header account button + drawer (`components/AuthShell.tsx` shared chrome), checkout prefilled from the session (`lib/context.tsx` customer state, `styles/auth.css`); backend `shop/authRoutes.js` (scrypt + HMAC tokens from `authCore.js`), `shop_customers` table, `backend/test/authRoutes.test.js`
- Orders linked to the account: `shop_orders.customer_id`, `GET /api/shop/orders` (bearer), `resolveCustomer` in `shop/customerAuth.js`; `/commandes` shows **Mes commandes** + account side card; stale token on checkout → `401 SESSION_EXPIRED`, session dropped, retry as guest
- Password reset (email link): `/mot-de-passe-oublie` + `/reinitialiser-mot-de-passe` (`pages/PasswordReset.tsx`), `POST /api/shop/auth/forgot|reset`, `shop_password_resets` (hashed single-use tokens), `SHOP_RESET_WEBHOOK_URL` delivery with console fallback + dev notice, `SHOP_STOREFRONT_URL`, `SHOP_RESET_TTL_MINUTES`
- Checkout for signed-in shoppers: account block replaces the name/e-mail/phone fields (phone asked only when the account has none); `Authorization: Bearer` sent with the order
- MySQL/API verification: `mysql2` needs `allowPublicKeyRetrieval` on loopback (`DB_TLS=1` for remote hosts); `local-mysql.sh` skips the binlog, creates `sohofi_account_test`, and pulls `libnuma` from the Ubuntu pool; `scripts/seed-dev.js` loads `public/catalog.json`; `test/account.mysql.test.js` walks the full account flow
- Accessibility lint fixes
- Stylesheets: `index.css` + `styles/chrome.css`, `commerce.css`, `pages.css`, `rtl.css`
- Cleanup: unused shadcn components and 60 unused packages removed; Tailwind kept for preflight + `sr-only`
- Backend: bad `/uploads` paths return a plain 404; Vite proxies `/shop-api` to `:5001`

## Setup (fresh clone)
- [x] `bun install` at the root and in `backend/`
- [x] `backend/.env` recreated from `backend/.env.example` (dev DB credentials, `SHOP_AUTH_SECRET`, `SHOP_STOREFRONT_URL`, reset TTL). Git-ignored, so a fresh clone must recreate it — production needs its own strong `SHOP_AUTH_SECRET`
- [x] MySQL 8.4 installed and running via `bash backend/scripts/local-mysql.sh start`; `bun run seed` loaded the snapshot (8 categories, 2 697 products, 987 sales rows)
- [x] Start the dev server on port 5176 (static catalogue mode, `public/catalog.json`)
- Root `.env` deliberately left without `VITE_SHOP_API_URL`: the preview stays in static mode because the API process does not survive the sandbox pausing. Set `VITE_SHOP_API_URL=/shop-api` (with the API running) for live catalogue/accounts/checkout

## In progress: Missing pages (MISSING_FEATURES.md section 4)
- [x] Routing: new views + French slugs, unknown paths -> 404 (`lib/shop.ts`, `lib/context.tsx`)
- [x] `lib/shopInfo.ts`: one place for legal identity, address, phone, email, hours (blanks until filled)
- [x] `lib/content.ts`: FR/AR long-form copy (legal notice, CGV, privacy 09-08, returns, FAQ, about)
- [x] i18n keys for info pages (FR + AR)
- [x] `components/InfoKit.tsx`: Blank, useInfoVars, Rich parser, richFill, BlockView, pageMeta, InfoHead, HelpIndex
- [x] Legal page renderer (x4) already in `pages/Legal.tsx`
- [x] Pages: FAQ, Contact (form -> WhatsApp/e-mail, click-to-load map), About, 404
- [x] App.tsx wiring
- [x] Footer help column + legal row, mobile menu help links, checkout consent line linking CGV + privacy (TSX)
- [x] `styles/info.css` (info pages) + main.tsx import
  - shared kit, Legal doc, FAQ, Contact, About, 404, RTL, print
- [x] chrome.css: 5-col footer, footer-link/tel/cta/legal row, menu-help; commerce.css: checkout-consent
- [x] Faq.tsx lint (already applied in source)
- [x] Lint clean, version 3
- [ ] Visual check of FR/AR + mobile + dark mode (preview screenshot unavailable, ask user)

## Open
- [ ] Check French, Arabic/RTL, mobile, and dark mode
- [ ] Fix `bun run catalog`: `scripts/build-catalog.mjs` requires `storefront/backend/shop/catalogRules.js` (monorepo path); should be `backend/shop/catalogRules.js`

## Backend + live checkout (MySQL running)
- [x] Start MySQL: `bash backend/scripts/local-mysql.sh install|start` (works without root)
- [x] `backend/scripts/seed-dev.js`: seed products, categories, and sales from `public/catalog.json`
- [x] Verify live catalogue, signup/login, signed-in + guest orders, my orders, password reset, order lookup against the running API (all steps passed)
- [x] `bun run test:mysql`: checkout suite + account flow suite, both green against MySQL 8.4
- [ ] Set root `.env` `VITE_SHOP_API_URL=/shop-api` when a browser session against the live API is wanted (only while the API is running, otherwise the catalogue fails to load)
- Note: `server.js` won't start without a database (`SELECT 1` on startup)
- Note: production password reset needs `SHOP_RESET_WEBHOOK_URL` (e-mail/SMS/WhatsApp gateway); without it links only reach the server log

## Staff order workflow
- [x] Schema: `shop_order_events`, `shop_staff_users` (+ `schema/shop-checkout.sql`)
- [x] `shop/staffAuth.js`: scrypt hashes, HMAC tokens (`SHOP_STAFF_SECRET`, typ `staff`), `resolveStaff` guard, login limiter
- [x] `shop/staffRoutes.js`: queue list + counts, detail, confirm, ship, deliver, cancel, note (all transitions audited)
- [x] Confirm freezes the hold (expiry → `9999-12-31`), deliver decrements `products.remaining_stock` and consumes holds, cancel releases holds
- [x] Expiry worker logs `expired` events; `invalidateShopCatalog()` after staff stock changes; shipped orders keep holding stock
- [x] `scripts/staff-user.js` CLI (add / passwd / disable / enable / list)
- [x] Tests: `test/staffAuth.test.js` (unit) + staff + claim sections in `test/account.mysql.test.js`
- [x] Frontend `/equipe`: login, queue tabs, order detail, cancel dialog (French/Arabic, lazy chunk + own CSS)
- [x] Queue search by order number / phone / customer name / e-mail (`?q=`, escaped LIKE, phone digits); search box in `/equipe`, result count, empty state
- [x] Customer status messages on confirm/ship/deliver/cancel (`shop/notify.js`: Resend e-mail + WhatsApp gateway, FR/AR copy, `notified` audit events, outcomes returned to the staff UI)
- [x] README + `.env.example` + schema updated
- [ ] Convert-to-till-sale / till consuming a web hold: still a Products Manager concern (delivering here decrements stock itself)

## Order claiming + reset delivery
- [x] Guest orders claimed ONLY through verified contact details (`claimGuestOrders` checks `email_verified_at` / `phone_verified_at`)
- [x] Contact verification: `shop_verifications` (hashed single-use tokens, 30 min), `POST /api/shop/auth/verify/send|confirm`, e-mail link (`/verification?token=…`) + 6-digit WhatsApp/logged code, `email_verified` / `phone_verified` on the customer payload
- [x] Storefront: `/verification` landing page, `VerificationPanel` (resend link, request code, code entry) on `/connexion` signed-in view and `/commandes`
- [x] Reset links: Resend e-mail (RESEND_API_KEY + SHOP_EMAIL_FROM/SHOP_RESET_FROM) → `SHOP_RESET_WEBHOOK_URL` → server log
- [ ] Real provider keys: no Resend key was available in this environment, so `backend/.env` keeps e-mail + WhatsApp unconfigured (console channel). Add `RESEND_API_KEY` + `SHOP_EMAIL_FROM` (and optionally `SHOP_WHATSAPP_WEBHOOK_URL`) in production
- [x] `/commandes`: signed-out shoppers see a Se connecter CTA above the lookup form; signed-in with no orders sees the empty state + a "Suivre par numéro" link instead of the form
- [ ] Rerun `bun run test:mysql` for the updated `test/account.mysql.test.js` (notification assertions + verification flow were written but not run end to end after the last interrupt)

## Self-service cancellation + receipt tools + crash screen
- [x] `shop/phone.js`: `normalisePhone` extracted (breaks the `shopRoutes` ↔ `notify` require cycle)
- [x] `POST /api/shop/orders/:number/cancel`: row lock, holds released, `cancelled` event with actor note, customer message, 409/404/400 rules, rate limit
- [x] `test/cancelOrder.test.js` (5 tests): guest cancel, account cancel + foreign order, non-pending 409, double/unknown 404, notification fan-out
- [x] Receipt: **Annuler la commande** (inline confirm, no browser `confirm()` in the iframe) + **Imprimer le reçu**
- [x] `context.cancelOrder` patches `myOrders` and the success receipt in place; `successPhone` keeps the guest phone for the fresh receipt
- [x] `ErrorBoundary` + `.crash` screen (FR/AR, context-free), wrapped around `<App />` in `main.tsx`
- [x] `@media print` in `pages.css`: only the receipt sheet prints (chrome, side cards, actions hidden)
- [x] Verified live against local MySQL + API: order → cancel → stock back to 3, second cancel 409, wrong phone 404
