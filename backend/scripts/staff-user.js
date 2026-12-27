#!/usr/bin/env node
// Manage back-office (/equipe) staff accounts. There is no self-service staff sign-up:
// every account is created here, with a scrypt-hashed password.
//
//   node scripts/staff-user.js list
//   node scripts/staff-user.js add <email> <name> [--role staff|manager] [--password <pw>]
//   node scripts/staff-user.js passwd <email> [--password <pw>]
//   node scripts/staff-user.js disable <email>
//   node scripts/staff-user.js enable <email>
//
// Without --password a random one is generated and printed once. `passwd`, `disable` and
// `enable` bump the account's token_version, so existing staff sessions stop working at once.
const path = require("node:path");
const {randomBytes} = require("node:crypto");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const {
    ensureStaffTables,
    normaliseStaffInput,
    normaliseStaffEmail,
    publicStaff,
    STAFF_ROLES
} = require("../shop/staffAuth");
const {hashPassword, PASSWORD_MIN} = require("../shop/authCore");

dotenv.config({path: path.resolve(__dirname, "../.env")});

/** Read `--flag value` from argv after the positional arguments. */
const flagOf = (argv, name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : undefined;
};

const positional = process.argv.slice(2).filter((arg, i, all) => !arg.startsWith("--") && !(i > 0 && all[i - 1].startsWith("--")));
const [command, ...rest] = positional;

const generatedPassword = () => randomBytes(12).toString("base64url");

const usage = () => {
    console.error("Usage: node scripts/staff-user.js <list|add|passwd|disable|enable> [email] [name] [--role staff|manager] [--password <pw>]");
    process.exit(2);
};

async function main() {
    if (!command) usage();
    const dbHost = process.env.DB_HOST || "127.0.0.1";
    const pool = mysql.createPool({
        host: dbHost,
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: process.env.DB_NAME || "products_manager",
        port: Number(process.env.DB_PORT || 3306),
        connectionLimit: 2,
        timezone: "Z",
        charset: "utf8mb4",
        ...(process.env.DB_TLS === "1"
            ? {ssl: {rejectUnauthorized: true}}
            : {allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(dbHost)})
    });

    try {
        await ensureStaffTables(pool);
        const password = flagOf(process.argv.slice(2), "password");

        if (command === "list") {
            const [rows] = await pool.execute("SELECT * FROM shop_staff_users ORDER BY id");
            if (rows.length === 0) {
                console.log("No staff accounts yet. Create one with: staff-user.js add <email> <name>");
                return;
            }
            for (const row of rows) {
                const staff = publicStaff(row);
                console.log(
                    `#${staff.id}  ${staff.email}  ${staff.name}  [${staff.role}]  ${staff.is_active ? "active" : "disabled"}  last login: ${staff.last_login_at || "never"}`
                );
            }
            return;
        }

        const email = normaliseStaffEmail(rest[0]);
        if (!email) {
            console.error("A valid e-mail is required.");
            process.exit(2);
        }

        if (command === "add") {
            const plain = password || generatedPassword();
            const parsed = normaliseStaffInput({
                name: rest[1],
                email,
                password: plain,
                role: flagOf(process.argv.slice(2), "role") || "staff"
            });
            if (parsed.error) {
                console.error(`${parsed.error}${parsed.field ? ` (${parsed.field})` : ""}`);
                process.exit(2);
            }
            const hash = await hashPassword(plain);
            try {
                const [result] = await pool.execute(
                    "INSERT INTO shop_staff_users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
                    [parsed.value.name, parsed.value.email, hash, parsed.value.role]
                );
                console.log(`Created staff #${result.insertId}: ${parsed.value.email} (${parsed.value.role})`);
            } catch (error) {
                if (error.code === "ER_DUP_ENTRY") {
                    console.error(`A staff account already exists for ${email}.`);
                    process.exit(1);
                }
                throw error;
            }
            if (!password) console.log(`Generated password (shown once): ${plain}`);
            return;
        }

        if (command === "passwd") {
            const plain = password || generatedPassword();
            if ([...plain].length < PASSWORD_MIN) {
                console.error(`Password must be at least ${PASSWORD_MIN} characters.`);
                process.exit(2);
            }
            const hash = await hashPassword(plain);
            const [result] = await pool.execute(
                "UPDATE shop_staff_users SET password_hash = ?, token_version = token_version + 1 WHERE email = ?",
                [hash, email]
            );
            if (result.affectedRows === 0) {
                console.error(`No staff account for ${email}.`);
                process.exit(1);
            }
            console.log(`Password updated for ${email}; existing staff sessions were revoked.`);
            if (!password) console.log(`Generated password (shown once): ${plain}`);
            return;
        }

        if (command === "disable" || command === "enable") {
            const active = command === "enable" ? 1 : 0;
            const [result] = await pool.execute(
                "UPDATE shop_staff_users SET is_active = ?, token_version = token_version + 1 WHERE email = ?",
                [active, email]
            );
            if (result.affectedRows === 0) {
                console.error(`No staff account for ${email}.`);
                process.exit(1);
            }
            console.log(`${email} ${active ? "enabled" : "disabled"}.`);
            return;
        }

        console.error(`Unknown command: ${command}`);
        console.error(`Known commands: list, add, passwd, disable, enable. Roles: ${STAFF_ROLES.join(", ")}.`);
        process.exit(2);
    } finally {
        await pool.end();
    }
}

main().catch((error) => {
    console.error("Staff user command failed:", error.message);
    process.exit(1);
});
