# Storefront — frontend redesign (2026-12-16, continued 2026-12-18)

## Design direction: “Le Comptoir”

Industrial hardware-catalogue aesthetic. Paper `#EFECE4`, ink `#0B2340`, and orange `#F76B03`. Use Big Shoulders Display, Schibsted Grotesk, and Spline Sans Mono; for Arabic, Alexandria and IBM Plex Sans Arabic.

Signature: every product without a photo gets a printed “shelf label” tile (aisle code, format, swatch, barcode) pinned on a pegboard.

## Done

- [x] **Library:** context (`searchIndex`, `bestSellers`, `goCatalog`), i18n, and `lib/catalogUi.ts`
- [x] **Components:** ProductVisual, ProductCard, Primitives, SearchBox, Dialog, Header, Footer, Toasts
- [x] **Components:** CartDrawer, CheckoutPanel (idempotent submit + quote review ported)
- [x] **Page:** Home
- [x] **Page:** Catalog
- [x] **Pages:** Product, Orders (`src/pages/Product.tsx`, `src/pages/Orders.tsx` — complete)

## Chosen tasks (in order)

### 1. App shell + entry wiring ✅
- [x] Replace the old 1675-line monolithic `src/App.tsx` with a thin shell that switches between Home / Catalog / Product / Orders
- [x] Wrap the views with `Header`, `Footer`, `CartDrawer`, `CheckoutPanel`, `Toasts`
- [x] Key the view wrapper (`.page-view`) by view / `productId` so ProductPage state resets and the entrance animation replays
- [x] Wrap `<App />` in `<ShopProvider>` in `src/main.tsx`
- [ ] Import the split stylesheets in `main.tsx` → moved to task 3 (files don't exist yet)
- [x] Confirmed nothing in the old App is unported (old `prompt()` saved-order lookup is replaced by the prefilled lookup form)
- [x] `<main id="main" tabIndex={-1}>` as the skip-link target
- [x] Added missing `t.description` key (fr + ar) used by Product page
- [x] tsc clean, build passes; remaining 7 Biome errors are exactly task 2

### 2. Accessibility lint fixes
- [ ] `CartDrawer.tsx:94` — progressbar becomes an `aria-hidden` div (the "Plus que X DH" text already says this); `<i>` at :100, :119 → `<span>`
- [ ] `CheckoutPanel.tsx:353` — `role="status"` → `<output>`; :358 quote-review drops its role, gets `aria-live="polite"`
- [ ] `Header.tsx:61` — decorative star `<i>` → `<span aria-hidden>` with class `topbar-star`
- [ ] `SearchBox.tsx:70` — drop `role="search"`
- [ ] `Toasts.tsx:9` — drop explicit `role="status"` (section is already polite); timer `<i>` at :32 → `<span>`
- [ ] `ProductCard.tsx:42,51`, `Primitives.tsx:146`, `ProductVisual.tsx:56` — `<i>` → `<span>` (update CSS selectors to match)

### 3. Stylesheet rewrite (replaces old DM Sans `index.css`) — IN PROGRESS (2026-12-19)
- Notes: dark mode = `prefers-color-scheme` (no toggle in app); no image base configured → every product renders the shelf label; `--rule` = strong 2px structural line, `--line` = soft rule, `--shadow-c` = hard-shadow colour; shelf labels + receipt stay light in dark mode; `.page-view` animates opacity only (a transform would trap the fixed `.buybar`)
- [ ] **`index.css`** — remove old Google Fonts `@import` (fonts already in `index.html`); keep Tailwind directives (shadcn `ui/` still uses them); check class names like `chip`, `price`, `step` don't clash with Tailwind utilities
- [ ] **Tokens** — light: paper / card / inset, 3 ink tones, 2 line weights, navy pair, orange + accessible text variant + soft wash, ok/warn/bad, label paper, hard shadow
- [ ] **Dark tokens** — deep navy base, navy surfaces slightly darker than paper, constant light text on them, adjusted orange/status colors
- [ ] **Base + primitives** — grain/noise overlay (lower opacity in dark), focus ring, kicker, buttons (primary orange with hard shadow lift, ink, ghost), price sizes, stepper, copy button, marquee, stamp, skeleton, state box, form fields (mono caps labels, orange hard shadow on focus, invalid state)
- [ ] **`styles/chrome.css`** — topbar, sticky blurred masthead (grid areas, two rows on mobile), skip link, search bar + panel, nav, language and cart buttons, aisle strip (hidden under 640px), dialog (full-screen transparent container; drawer / menu / bottom sheet slide-ins; wider checkout drawer), toasts, footer
- [ ] **`styles/commerce.css`** — shelf label (band, code, hole punch, swatch, spec text with container queries, thumb + detail sizes), photo tile, product card (pegboard visual, add badge, meta, name, price, add button), cart drawer (free-delivery meter, lines, totals), checkout (fields, method cards, quote review)
- [ ] **`styles/pages.css`** — home hero (blueprint grid, photo + caption, tilted ticket, stamp, stats), aisle cards, service band, visit section + swinging pegboard tags; page header + breadcrumb + aisle badge; catalog filters (sticky at 140px, range slider, toggle, toolbar, sort, chips, load more, empty shelf); product page (frame, info, buy row, spec table, mobile buy bar); orders (track card, receipt with conic-gradient zigzag mask + shadow wrapper and light-scoped tokens, timeline with pulsing current dot, success banner, side cards)
- [ ] **`styles/rtl.css`** — Arabic fallbacks in display/body/mono stacks, `letter-spacing: 0` under `dir="rtl"`, smaller hero/page titles, Latin labels and numbers pinned to Big Shoulders, marquee track forced `direction: ltr`
- [ ] Page transitions + `prefers-reduced-motion` handling

### 4. Verification
- [ ] `bun install`, run lint (tsc + Biome) and `bun run build`
- [ ] Start dev server (port 5176) and check FR, AR/RTL, mobile, and dark mode
- [ ] Create a version
