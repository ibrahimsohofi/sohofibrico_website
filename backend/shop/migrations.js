// Versioned schema migrations for the storefront database.
//
// Every migration has a stable id and runs exactly once: applied ids are recorded in
// `shop_schema_migrations`, so the API start-up no longer re-runs ad-hoc DDL on every boot.
// MySQL DDL commits implicitly, so a migration is not wrapped in a transaction: each id is
// recorded right after its steps succeed, and a failed id is retried on the next start.
//
// Adding a migration:
//   1. append {id: "0007-...", async up(pool) { await pool.execute("ALTER TABLE ...") }}
//   (0004 promo codes, 0005 stock alerts, 0006 order promo columns are already in the list below)
//   2. keep it idempotent where MySQL allows (IF NOT EXISTS / information_schema checks), since a
//      process that dies between the DDL and the bookkeeping INSERT will run it again.
const {ensureShopTables} = require("./shopRoutes");
const {ensureAuthTables} = require("./authRoutes");
const {ensureStaffTables} = require("./staffAuth");

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS shop_schema_migrations (
    id VARCHAR(120) PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/**
 * Ordered migrations. The first three adopt the schema that predates versioning: their `up`
 * functions are the existing idempotent ensure* helpers, so an older database gets them recorded
 * as applied on its first start with no data change.
 */
const MIGRATIONS = [
    {id: "0001-shop-tables", up: (pool) => ensureShopTables(pool)},
    {id: "0002-auth-tables", up: (pool) => ensureAuthTables(pool)},
    {id: "0003-staff-tables", up: (pool) => ensureStaffTables(pool)},
    {
        id: "0004-promo-tables",
        up: async (pool) => {
            await pool.execute(`CREATE TABLE IF NOT EXISTS shop_promos (
                id INT AUTO_INCREMENT PRIMARY KEY,
                code VARCHAR(40) NOT NULL UNIQUE,
                kind ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
                value DECIMAL(10,2) NOT NULL,
                min_subtotal DECIMAL(10,2) NOT NULL DEFAULT 0,
                max_uses INT NULL,
                used_count INT NOT NULL DEFAULT 0,
                starts_at DATETIME NULL,
                ends_at DATETIME NULL,
                is_active TINYINT NOT NULL DEFAULT 1,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
            await pool.execute(`CREATE TABLE IF NOT EXISTS shop_promo_redemptions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                promo_id INT NOT NULL,
                order_id INT NOT NULL,
                discount DECIMAL(10,2) NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_shop_promo_order (order_id),
                INDEX idx_shop_promo_redemptions_promo (promo_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        }
    },
    {
        id: "0005-stock-alert-tables",
        up: async (pool) => {
            await pool.execute(`CREATE TABLE IF NOT EXISTS shop_stock_alerts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                product_id INT NOT NULL,
                email VARCHAR(160) NULL,
                phone VARCHAR(20) NULL,
                language VARCHAR(5) NOT NULL DEFAULT 'fr',
                status ENUM('pending','sent','cancelled') NOT NULL DEFAULT 'pending',
                attempts INT NOT NULL DEFAULT 0,
                notified_at DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_shop_stock_alerts_product (product_id, status),
                INDEX idx_shop_stock_alerts_status (status, created_at),
                INDEX idx_shop_stock_alerts_email (email)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        }
    },
    {
        id: "0006-order-promo-columns",
        up: async (pool) => {
            const [columns] = await pool.execute(
                "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shop_orders'"
            );
            const names = new Set(columns.map((row) => String(row.COLUMN_NAME || row.column_name)));
            if (!names.has("promo_code")) {
                await pool.execute("ALTER TABLE shop_orders ADD COLUMN promo_code VARCHAR(40) NULL AFTER total");
            }
            if (!names.has("discount")) {
                await pool.execute("ALTER TABLE shop_orders ADD COLUMN discount DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER total");
            }
        }
    }
];

/**
 * Apply every pending migration, in order.
 * @param {import("mysql2/promise").Pool} pool
 * @param {{log?: (line: string) => void, migrations?: typeof MIGRATIONS}} [options]
 * @returns {Promise<{applied: string[], skipped: string[]}>}
 */
const migrate = async (pool, options = {}) => {
    const log = options.log || ((line) => console.log(line));
    const migrations = options.migrations || MIGRATIONS;
    await pool.execute(MIGRATIONS_TABLE);
    const [rows] = await pool.execute("SELECT id FROM shop_schema_migrations");
    const done = new Set(rows.map((row) => String(row.id)));
    const applied = [];
    const skipped = [];
    for (const migration of migrations) {
        if (done.has(migration.id)) {
            skipped.push(migration.id);
            continue;
        }
        await migration.up(pool);
        await pool.execute("INSERT INTO shop_schema_migrations (id) VALUES (?)", [migration.id]);
        applied.push(migration.id);
        log(`Schema migration applied: ${migration.id}`);
    }
    if (applied.length === 0) log(`Schema up to date (${skipped.length} migration(s) already applied)`);
    return {applied, skipped};
};

module.exports = {MIGRATIONS, MIGRATIONS_TABLE, migrate};
