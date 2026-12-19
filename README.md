# SOHOFIBRICO — Storefront

French/Arabic RTL customer storefront, separate from the internal manager interfaces. Built with React, TypeScript, and Vite; its dedicated commerce API is an Express/MySQL service under `backend/`.

## Features

- Home page with product categories, real catalogue best-sellers, and delivery/pickup information.
- Searchable, filterable catalogue with category, maximum-price, in-stock, and sort controls; active filters are reflected in the URL.
- Product detail pages with quantity selection, related products, cart actions, and an optional WhatsApp product link.
- Persistent local cart, cash-on-delivery checkout for delivery or pickup, server-verified price/stock totals, and order confirmation.
- Order-status lookup using the order number and customer phone; recent order numbers are kept in this browser only.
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

It reads the existing product/category tables from the configured database (default schema `products_manager`) and provisions `shop_orders`, `shop_order_items`, and `shop_stock_reservations`. The same three-table DDL is available in [`backend/schema/shop-checkout.sql`](backend/schema/shop-checkout.sql) for manual schema setup; it does not create the Products Manager `products`, `categories`, or `sales` tables. It exposes `GET /health`, `GET /api/shop/catalog`, `POST /api/shop/orders`, and `GET /api/shop/orders/:orderNumber?phone=...`. Configure `SHOP_ALLOWED_ORIGINS` with the storefront origin(s); set `SHOP_UPLOADS_DIR` if product images are not in the default manager upload folder. Keep database credentials only in the API service environment.

### COD stock reservations

Order creation re-reads prices and on-hand stock from MySQL. It locks the requested product rows in ascending ID order, subtracts unexpired reservations, and inserts the pending order, line items, and stock holds in one transaction. A hold expires after `SHOP_RESERVATION_MINUTES` (default 15; allowed range 1–120). Expiry comparisons use UTC database time. A cleanup worker runs at startup and every 30 seconds; the checkout query excludes expired holds even if cleanup is delayed.

Reservations do not decrement `products.remaining_stock`. The public catalogue and the product-manager availability, single-sale, batch-sale, and integration stock-subtraction routes calculate free-to-sell stock as on-hand stock minus active holds. The reservation transaction requires InnoDB tables and MySQL support for `SKIP LOCKED` (MySQL 8+).

The staff workflow is still incomplete. There is no online-order queue or order-to-till operation that consumes a matching hold. A regular till sale cannot use units held for a COD order, and the till controller still processes a ticket line by line instead of using the batch transaction. Before production, add an authenticated staff action to confirm, cancel, or convert a web order to a till sale; conversion must consume its hold exactly once and post the sale atomically. Guard direct inventory edits against held quantities or require an audited override. Checkout, live catalogue, and tracking require a reachable API and MySQL database.

### MySQL checkout integration and concurrency tests

The opt-in `backend/test/shopRoutes.mysql.test.js` suite runs the Express checkout routes against InnoDB tables. It checks authoritative catalogue refresh, order and reservation creation, idempotent replay, quote-change rejection, two simultaneous reservations for the last unit, and transaction rollback after an injected hold-write failure. MariaDB is usable as a local MySQL-compatible test engine; production MySQL 8 behavior still needs its own verification.

Create a disposable database named exactly `sohofi_checkout_test`, grant a test-only account access to that schema, then run this from `storefront/backend`:

```bash
export SHOP_TEST_MYSQL_URL='mysql://test_user:test_password@127.0.0.1:3306/sohofi_checkout_test'
npm run test:mysql
```

The suite drops and recreates only `categories`, `products`, `sales`, `shop_orders`, `shop_order_items`, and `shop_stock_reservations` in that schema. It refuses any other database name. Never point it at a development or production database. The ordinary `npm test` suite skips the MySQL test when `SHOP_TEST_MYSQL_URL` is unset.

Build with `bun run build` (or `npm run build`). The static host must serve `index.html` as a fallback for `/catalogue`, `/commandes`, and `/produit/:id` routes. Deploy the `backend/` API separately as a persistent Node service, configure MySQL and the public API origin, and then build the frontend. Regenerate `public/catalog.json` before publishing a fresh static catalogue. No website has been published or made permanent as part of this work.
# sohofibrico_website
# sohofibrico_website
# sohofibrico_website
