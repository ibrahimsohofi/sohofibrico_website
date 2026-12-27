const test = require("node:test");
const assert = require("node:assert/strict");
const {MIGRATIONS, migrate} = require("../shop/migrations");

/** Fake pool that records statements and keeps a shop_schema_migrations table in memory. */
const fakePool = (alreadyApplied = []) => {
    const applied = new Set(alreadyApplied);
    const statements = [];
    let migrationsTableExists = false;
    const pool = {
        async execute(sql, params = []) {
            const statement = sql.replace(/\s+/g, " ").trim();
            statements.push(statement);
            if (/^CREATE TABLE IF NOT EXISTS shop_schema_migrations/i.test(statement)) {
                migrationsTableExists = true;
                return [{affectedRows: 0}, []];
            }
            if (/^SELECT id FROM shop_schema_migrations/i.test(statement)) {
                return [[...applied].map((id) => ({id})), []];
            }
            if (/^INSERT INTO shop_schema_migrations/i.test(statement)) {
                applied.add(params[0]);
                return [{affectedRows: 1}, []];
            }
            return [{affectedRows: 0}, []];
        }
    };
    return {pool, statements, applied, hasTable: () => migrationsTableExists};
};

const stubs = () => {
    const calls = [];
    const migrations = [
        {id: "0001-one", up: async () => calls.push("one")},
        {id: "0002-two", up: async () => calls.push("two")}
    ];
    return {calls, migrations};
};

test("migrations run once, in order, and are recorded", async () => {
    const db = fakePool();
    const {calls, migrations} = stubs();
    const lines = [];
    const result = await migrate(db.pool, {migrations, log: (line) => lines.push(line)});
    assert.deepEqual(calls, ["one", "two"]);
    assert.deepEqual(result.applied, ["0001-one", "0002-two"]);
    assert.deepEqual(result.skipped, []);
    assert.equal(db.hasTable(), true);
    assert.deepEqual([...db.applied], ["0001-one", "0002-two"]);
    assert.equal(lines.length, 2);
});

test("a second start applies nothing", async () => {
    const db = fakePool(["0001-one", "0002-two"]);
    const {calls, migrations} = stubs();
    const lines = [];
    const result = await migrate(db.pool, {migrations, log: (line) => lines.push(line)});
    assert.deepEqual(calls, []);
    assert.deepEqual(result.applied, []);
    assert.deepEqual(result.skipped, ["0001-one", "0002-two"]);
    assert.match(lines[0], /Schema up to date \(2 migration\(s\) already applied\)/);
});

test("only the pending migration runs on an older database", async () => {
    const db = fakePool(["0001-one"]);
    const {calls, migrations} = stubs();
    const result = await migrate(db.pool, {migrations, log: () => {}});
    assert.deepEqual(calls, ["two"]);
    assert.deepEqual(result.applied, ["0002-two"]);
    assert.deepEqual(result.skipped, ["0001-one"]);
});

test("a failing migration is not recorded, so the next start retries it", async () => {
    const db = fakePool();
    let fails = true;
    const migrations = [
        {
            id: "0001-flaky",
            up: async () => {
                if (fails) throw new Error("boom");
            }
        }
    ];
    await assert.rejects(async () => migrate(db.pool, {migrations, log: () => {}}), /boom/);
    assert.equal(db.applied.size, 0);
    fails = false;
    const result = await migrate(db.pool, {migrations, log: () => {}});
    assert.deepEqual(result.applied, ["0001-flaky"]);
    assert.equal(db.applied.has("0001-flaky"), true);
});

test("the shipped baseline adopts the existing shop, auth and staff tables", () => {
    assert.deepEqual(MIGRATIONS.map((migration) => migration.id), [
        "0001-shop-tables",
        "0002-auth-tables",
        "0003-staff-tables"
    ]);
    assert.ok(MIGRATIONS.every((migration) => typeof migration.up === "function"));
});
