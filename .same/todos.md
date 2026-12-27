# SOHOFIBRICO Storefront — Todos

## Design: "Le Comptoir"
- Industrial hardware-catalogue look: paper `#EFECE4`, ink `#0B2340`, orange `#F76B03`
- Fonts: Big Shoulders Display, Schibsted Grotesk, Spline Sans Mono; Arabic: Alexandria, IBM Plex Sans Arabic
- Products without photos get a printed shelf-label tile on a pegboard
- Dark mode follows `prefers-color-scheme` (no toggle); shelf labels and receipt stay light
- `.page-view` animates opacity only; a transform would trap the fixed `.buybar`

## Done
- Frontend redesign: thin `App.tsx` shell, all components, Home / Catalog / Product / Orders pages
- Customer accounts: `/connexion` + `/inscription` (`pages/Auth.tsx`), header account button + drawer, checkout prefilled from the session (`lib/context.tsx` customer state, `styles/auth.css`); backend `shop/authRoutes.js` (scrypt + HMAC tokens from `authCore.js`), `shop_customers` table, `backend/test/authRoutes.test.js`
- Accessibility lint fixes
- Stylesheets: `index.css` + `styles/chrome.css`, `commerce.css`, `pages.css`, `rtl.css`
- Cleanup: unused shadcn components and 60 unused packages removed; Tailwind kept for preflight + `sr-only`
- Backend: bad `/uploads` paths return a plain 404; Vite proxies `/shop-api` to `:5001`

## Setup (fresh clone)
- [x] `bun install` at the root (backend/ not installed yet, not needed for static mode)
- [ ] Recreate `backend/.env` from `backend/.env.example` (DB credentials, `SHOP_STAFF_SECRET`, checkout rules, `SHOP_AUTH_SECRET` 32+ chars for customer accounts)
- [x] Start the dev server on port 5176 (static catalogue mode, `public/catalog.json`)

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

## Backend + live checkout (blocked on MySQL)
- [ ] Start MySQL: `bash backend/scripts/local-mysql.sh install|start` (works without root)
- [ ] `backend/scripts/seed-dev.js`: seed products, categories, and sales from `public/catalog.json`
- [ ] Set root `.env` `VITE_SHOP_API_URL=/shop-api`, only after the API is running (otherwise the catalogue fails to load)
- [ ] Verify live catalogue, checkout, and order lookup end to end
- Note: `server.js` won't start without a database (`SELECT 1` on startup)

## Staff order workflow
- [ ] Schema: `shop_orders` audit columns, `shop_order_events`, `shop_staff_users` (+ `schema/shop-checkout.sql`)
- [ ] `shop/staffAuth.js`: scrypt hashes, HMAC tokens, `requireStaff`, login limiter
- [ ] `shop/staffOrders.js`: list, detail, confirm, cancel, convert to till sale, deliver, note
- [ ] Expiry worker logs `expired` events; invalidate catalogue cache after staff stock changes
- [ ] `scripts/staff-user.js` CLI (add / passwd / disable / enable / list)
- [ ] MySQL integration tests for staff flows
- [ ] Frontend `/equipe`: login, queue, order detail, dialogs (lazy-loaded, French/Arabic)
- [ ] README update, lint, build, version
