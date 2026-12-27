#!/usr/bin/env node
// Manage promo codes. There is no back-office screen for them yet: a code is created here.
//
//   node scripts/promo.js list
//   node scripts/promo.js add <code> <percent|fixed> <value> [--min <mad>] [--max-uses <n>] [--from <iso>] [--until <iso>]
//   node scripts/promo.js disable <code>
//   node scripts/promo.js enable <code>
//
// Examples:
//   node scripts/promo.js add BIENVENUE10 percent 10 --min 200 --max-uses 500
//   node scripts/promo.js add REMISE50 fixed 50 --until 2027-01-31
//
// Codes are stored uppercase; the discount is applied to the subtotal (before delivery) at
// checkout and re-validated server-side, so a code edited here changes live orders at once.
const path = require("node:path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const {migrate} = require("../shop/migrations");
const {normalisePromoCode, normalisePromoValue} = require("../shop/promo");

dotenv.config({path: path.resolve(__dirname, "../.env")});

const argv = process.argv.slice(2);
const flag = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : undefined;
};
const positional = argv.filter((arg, i, all) => !arg.startsWith("--") && !(i > 0 && all[i - 1].startsWith("--")));
const [command, ...rest] = positional;

const usage = () => {
    console.error("Usage: node scripts/promo.js <list|add|disable|enable> [code] [percent|fixed] [value] [--min N] [--max-uses N] [--from ISO] [--until ISO]");
    process.exit(1);
};

const asUtcDateTime = (value) => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error(`Date invalide : ${value}`);
    return date.toISOString().slice(0, 19).replace("T", " ");
};

async function main() {
    if (!command) usage();
    const pool = mysql.createPool({
        host: process.env.DB_HOST || "127.0.0.1",
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: process.env.DB_NAME || "products_manager",
        port: Number(process.env.DB_PORT || 3306),
        connectionLimit: 2,
        timezone: "Z",
        decimalNumbers: true,
        charset: "utf8mb4",
        ...(process.env.DB_TLS === "1"
            ? {ssl: {rejectUnauthorized: true}}
            : {allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(process.env.DB_HOST || "127.0.0.1")})
    });
    try {
        await migrate(pool, {log: () => {}});
        if (command === "list") {
            const [rows] = await pool.execute("SELECT * FROM shop_promos ORDER BY created_at DESC, id DESC");
            if (rows.length === 0) return console.log("Aucun code promo.");
            for (const row of rows) {
                const state = Number(row.is_active) === 1 ? "actif" : "désactivé";
                const limit = row.max_uses === null ? "∞" : `${row.used_count}/${row.max_uses}`;
                const min = Number(row.min_subtotal) > 0 ? ` · min ${row.min_subtotal} MAD` : "";
                const until = row.ends_at ? ` · jusqu'au ${new Date(row.ends_at).toISOString().slice(0, 10)}` : "";
                const kind = row.kind === "percent" ? `${row.value}%` : `${row.value} MAD`;
                console.log(`${row.code.padEnd(16)} ${kind.padEnd(10)} ${state.padEnd(9)} utilisé ${limit}${min}${until}`);
            }
            return;
        }
        if (command === "add") {
            const code = normalisePromoCode(rest[0]);
            if (!code) throw new Error("Code invalide : 3 à 40 caractères A-Z, 0-9, _ ou -");
            const kind = String(rest[1] || "percent").toLowerCase();
            const value = normalisePromoValue(kind, rest[2]);
            if (value.error) throw new Error(value.error);
            const minRaw = flag("min");
            const minSubtotal = minRaw === undefined ? 0 : Number(minRaw);
            if (!Number.isFinite(minSubtotal) || minSubtotal < 0) throw new Error("--min invalide");
            const maxUsesRaw = flag("max-uses");
            const maxUses = maxUsesRaw === undefined ? null : Number(maxUsesRaw);
            if (maxUses !== null && (!Number.isSafeInteger(maxUses) || maxUses < 1)) throw new Error("--max-uses invalide");
            const startsAt = asUtcDateTime(flag("from"));
            const endsAt = asUtcDateTime(flag("until"));
            await pool.execute(
                `INSERT INTO shop_promos (code, kind, value, min_subtotal, max_uses, starts_at, ends_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [code, kind, value.value, minSubtotal, maxUses, startsAt, endsAt]
            );
            console.log(`Code ${code} créé (${kind === "percent" ? `${value.value}%` : `${value.value} MAD`}).`);
            return;
        }
        if (command === "disable" || command === "enable") {
            const code = normalisePromoCode(rest[0]);
            if (!code) throw new Error("Code invalide");
            const [result] = await pool.execute("UPDATE shop_promos SET is_active = ? WHERE code = ?", [
                command === "enable" ? 1 : 0,
                code
            ]);
            if (Number(result.affectedRows) === 0) throw new Error(`Code inconnu : ${code}`);
            console.log(`Code ${code} ${command === "enable" ? "activé" : "désactivé"}.`);
            return;
        }
        usage();
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error(`Promo : ${error.message}`);
    process.exit(1);
});
