#!/usr/bin/env node
// Seed the local development database from the static catalogue snapshot.
//
//   node scripts/seed-dev.js            # upsert public/catalog.json into the DB_* database
//   node scripts/seed-dev.js --force    # delete existing products/categories/sales first
//
// Development only: production reads the Products Manager tables, which own `products`,
// `categories` and `sales`. This script creates those three tables when they are missing
// (minimal columns the storefront API reads) and also runs the shop/auth table setup.
// It never touches shop_orders, shop_order_items, shop_stock_reservations or shop_customers.
const path = require("node:path");
const fs = require("node:fs");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");

dotenv.config({path: path.resolve(__dirname, "../.env")});

const CATALOG_PATH = path.resolve(__dirname, "../../public/catalog.json");
const BATCH_SIZE = 200;

const CORE_TABLES = [
    `CREATE TABLE IF NOT EXISTS categories (
        id INT PRIMARY KEY,
        name_fr VARCHAR(120) NOT NULL,
        name_ar VARCHAR(120) NULL,
        description_fr TEXT NULL,
        description_ar TEXT NULL,
        color VARCHAR(20) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS products (
        id INT PRIMARY KEY,
        name_fr VARCHAR(160) NOT NULL,
        name_ar VARCHAR(160) NULL,
        description_fr TEXT NULL,
        description_ar TEXT NULL,
        category_id INT NULL,
        selling_price DECIMAL(10,2) NOT NULL,
        purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0,
        remaining_stock INT NOT NULL DEFAULT 0,
        min_stock_level INT NOT NULL DEFAULT 0,
        unit VARCHAR(30) NULL,
        image_url VARCHAR(255) NULL,
        brand VARCHAR(100) NULL,
        sku VARCHAR(80) NULL,
        barcode VARCHAR(80) NULL,
        weight DECIMAL(10,2) NULL,
        dimensions VARCHAR(100) NULL,
        warranty_months INT NULL,
        is_featured TINYINT NOT NULL DEFAULT 0,
        is_active TINYINT NOT NULL DEFAULT 1,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_dev_products_category (category_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS sales (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT NULL,
        quantity INT NOT NULL DEFAULT 0,
        INDEX idx_dev_sales_product (product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
];

/** Split rows into INSERT statements of at most `BATCH_SIZE` rows. */
const insertBatches = async (pool, table, columns, rows) => {
    const placeholders = `(${columns.map(() => "?").join(", ")})`;
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
        const chunk = rows.slice(start, start + BATCH_SIZE);
        await pool.query(
            `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${chunk.map(() => placeholders).join(", ")}`,
            chunk.flat()
        );
    }
};

async function main() {
    const force = process.argv.includes("--force");
    if (!fs.existsSync(CATALOG_PATH)) throw new Error(`Catalogue snapshot not found at ${CATALOG_PATH}`);
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
    const products = Array.isArray(catalog.products) ? catalog.products : [];
    const categories = Array.isArray(catalog.categories) ? catalog.categories : [];
    if (products.length === 0) throw new Error("The catalogue snapshot has no products");

    const dbHost = process.env.DB_HOST || "127.0.0.1";
    const pool = mysql.createPool({
        host: dbHost,
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: process.env.DB_NAME || "products_manager",
        port: Number(process.env.DB_PORT || 3306),
        connectionLimit: 4,
        timezone: "Z",
        decimalNumbers: true,
        charset: "utf8mb4",
        // Same rule as server.js: the RSA key fetch is only allowed on loopback.
        ...(process.env.DB_TLS === "1"
            ? {ssl: {rejectUnauthorized: true}}
            : {allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(dbHost)})
    });

    try {
        for (const statement of CORE_TABLES) await pool.query(statement);
        // The API creates its own tables on startup; doing it here means a seeded database is
        // ready for `npm run dev` even if the first request races the schema check.
        const {ensureShopTables} = require("../shop/shopRoutes");
        const {ensureAuthTables} = require("../shop/authRoutes");
        await ensureShopTables(pool);
        await ensureAuthTables(pool);

        if (force) {
            await pool.query("SET FOREIGN_KEY_CHECKS = 0");
            for (const table of ["sales", "products", "categories"]) {
                await pool.query(`DELETE FROM ${table}`);
            }
            await pool.query("SET FOREIGN_KEY_CHECKS = 1");
        }

        const categoryRows = categories.map((c) => [
            Number(c.id),
            String(c.name || `#${c.id}`).slice(0, 120),
            c.name_ar ? String(c.name_ar).slice(0, 120) : null,
            c.description || null,
            c.description_ar || null,
            c.color || null
        ]);
        if (categoryRows.length) {
            await insertBatches(pool, "categories", ["id", "name_fr", "name_ar", "description_fr", "description_ar", "color"], categoryRows);
        }

        const productRows = products.map((p) => {
            const price = Math.round(Number(p.price) * 100) / 100;
            // Dev-only cost price: the catalogue snapshot has no purchase prices, and the shop
            // hides a product whose price and purchase price are both <= 1 MAD.
            const purchase = Math.round(price * 0.6 * 100) / 100;
            return [
                Number(p.id),
                String(p.name || `#${p.id}`).slice(0, 160),
                p.name_ar ? String(p.name_ar).slice(0, 160) : null,
                p.description || null,
                p.description_ar || null,
                p.category_id === null || p.category_id === undefined ? null : Number(p.category_id),
                price,
                purchase,
                Number.isFinite(Number(p.stock)) ? Math.trunc(Number(p.stock)) : 0,
                Number.isFinite(Number(p.min_stock)) ? Math.trunc(Number(p.min_stock)) : 0,
                p.unit || "piece",
                p.image || null,
                p.brand || null,
                p.sku || null,
                p.barcode || null,
                Number.isFinite(Number(p.weight)) && Number(p.weight) > 0 ? Number(p.weight) : null,
                p.dimensions || null,
                Number.isFinite(Number(p.warranty_months)) && Number(p.warranty_months) > 0 ? Number(p.warranty_months) : null,
                p.featured ? 1 : 0,
                1
            ];
        });
        await insertBatches(
            pool,
            "products",
            [
                "id", "name_fr", "name_ar", "description_fr", "description_ar", "category_id", "selling_price",
                "purchase_price", "remaining_stock", "min_stock_level", "unit", "image_url", "brand", "sku",
                "barcode", "weight", "dimensions", "warranty_months", "is_featured", "is_active"
            ],
            productRows
        );

        // One synthetic sale row per product that has a sold count in the snapshot.
        const saleRows = products
            .filter((p) => Number(p.sold) > 0)
            .map((p) => [Number(p.id), Math.trunc(Number(p.sold))]);
        if (saleRows.length) await insertBatches(pool, "sales", ["product_id", "quantity"], saleRows);

        const [[counts]] = await pool.query(
            "SELECT (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM sales) AS sales"
        );
        console.log(
            `Seeded ${process.env.DB_NAME || "products_manager"}: ${counts.categories} categories, ${counts.products} products, ${counts.sales} sales rows`
        );
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error("Seed failed:", error.message);
    process.exit(1);
});
