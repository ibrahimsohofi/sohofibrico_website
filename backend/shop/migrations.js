// Versioned schema migrations for the storefront database.
//
// Every migration has a stable id and runs exactly once: applied ids are recorded in
// `shop_schema_migrations`, so the API start-up no longer re-runs ad-hoc DDL on every boot.
// MySQL DDL commits implicitly, so a migration is not wrapped in a transaction: each id is
// recorded right after its steps succeed, and a failed id is retried on the next start.
//
// Adding a migration:
//   1. append {id: "0004-...", async up(pool) { await pool.execute("ALTER TABLE ...") }}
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
    {id: "0003-staff-tables", up: (pool) => ensureStaffTables(pool)}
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
