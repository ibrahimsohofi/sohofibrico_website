#!/usr/bin/env node
// Builds public/catalog.json, the static catalogue the online shop reads when no live API is
// configured (VITE_SHOP_API_URL empty). Run it again before each deploy so prices and stock are
// current — or snapshot the live API with --from-api.
//
//   bun run catalog -- --from-api http://localhost:5001   # from the running storefront API
//   bun run catalog -- --from-sql path/to/dump.sql        # from a phpMyAdmin / mysqldump file
//   bun run catalog -- --out /tmp/catalog.json            # another destination
//
// The default source is public/catalog.json's own live counterpart: the storefront API on
// http://localhost:5001, so there is no missing SQL snapshot to ship. Publication rules (price
// not entered, placeholder images, private columns) live in backend/shop/catalogRules.js, shared
// with GET /api/shop/catalog.
// No dependencies: Node 18+ or Bun.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..");
const require = createRequire(import.meta.url);
const { buildCatalog } = require(join(APP_ROOT, "backend/shop/catalogRules.js"));
const DEFAULT_API = process.env.SHOP_API_URL || "http://localhost:5001";

function parseArgs(argv) {
  const args = { fromSql: null, fromApi: null, out: join(APP_ROOT, "public/catalog.json") };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const next = argv[i + 1];
    if (key === "--from-sql" && next) {
      args.fromSql = resolve(next);
      i++;
    } else if (key === "--from-api" && next) {
      args.fromApi = next.replace(/\/+$/, "");
      i++;
    } else if (key === "--out" && next) {
      args.out = resolve(next);
      i++;
    }
  }
  if (!args.fromSql && !args.fromApi) args.fromApi = DEFAULT_API.replace(/\/+$/, "");
  return args;
}

/**
 * Reads every row of `INSERT INTO \`table\` (...) VALUES (...), (...);` statements of a
 * phpMyAdmin / mysqldump file. Handles quoted strings with \-escapes and '' doubling.
 */
function parseInsertRows(sql, table) {
  const rows = [];
  const header = new RegExp(`INSERT INTO \`${table}\` \\(([^)]*)\\) VALUES\\s*`, "g");
  let match = header.exec(sql);
  while (match) {
    const columns = match[1].split(",").map((c) => c.trim().replace(/`/g, ""));
    let i = header.lastIndex;
    for (;;) {
      while (sql[i] === " " || sql[i] === "\n" || sql[i] === "\r" || sql[i] === ",") i++;
      if (sql[i] !== "(") break;
      i++;
      const values = [];
      for (;;) {
        while (sql[i] === " ") i++;
        if (sql[i] === "'") {
          let text = "";
          i++;
          for (;;) {
            const c = sql[i];
            if (c === undefined) throw new Error(`Unterminated string in ${table}`);
            if (c === "\\") {
              const n = sql[i + 1];
              text += n === "n" ? "\n" : n === "r" ? "\r" : n === "t" ? "\t" : n === "0" ? "" : n;
              i += 2;
              continue;
            }
            if (c === "'") {
              if (sql[i + 1] === "'") {
                text += "'";
                i += 2;
                continue;
              }
              i++;
              break;
            }
            text += c;
            i++;
          }
          values.push(text);
        } else {
          let raw = "";
          while (sql[i] !== "," && sql[i] !== ")") {
            raw += sql[i];
            i++;
          }
          raw = raw.trim();
          values.push(raw === "NULL" ? null : Number(raw));
        }
        while (sql[i] === " ") i++;
        if (sql[i] === ",") {
          i++;
          continue;
        }
        if (sql[i] === ")") {
          i++;
          break;
        }
      }
      const row = {};
      columns.forEach((column, k) => {
        row[column] = values[k];
      });
      rows.push(row);
      if (sql[i] === ";") break;
    }
    match = header.exec(sql);
  }
  return rows;
}

async function fromSql(file) {
  const sql = await readFile(file, "utf8");
  const products = parseInsertRows(sql, "products");
  const categories = parseInsertRows(sql, "categories");
  const sales = parseInsertRows(sql, "sales");
  const soldByProduct = new Map();
  for (const sale of sales) {
    if (sale.product_id === null) continue;
    soldByProduct.set(sale.product_id, (soldByProduct.get(sale.product_id) || 0) + (Number(sale.quantity) || 0));
  }
  if (products.length === 0) throw new Error(`No \`products\` rows found in ${file}`);
  return buildCatalog({ products, categories, soldByProduct, source: "sql" });
}

async function fromApi(base) {
  const res = await fetch(`${base}/api/shop/catalog`);
  if (!res.ok) throw new Error(`GET ${base}/api/shop/catalog -> HTTP ${res.status}`);
  const body = await res.json();
  if (!body?.catalog?.products) throw new Error("Unexpected response: no catalog.products");
  return { ...body.catalog, source: "api-snapshot" };
}

const args = parseArgs(process.argv.slice(2));
try {
  const catalog = args.fromApi ? await fromApi(args.fromApi) : await fromSql(args.fromSql);
  await mkdir(dirname(args.out), { recursive: true });
  await writeFile(args.out, JSON.stringify(catalog));
  const inStock = catalog.products.filter((p) => p.stock > 0).length;
  const withImage = catalog.products.filter((p) => p.image).length;
  const sold = catalog.products.filter((p) => p.sold).length;
  console.log(`Catalogue written to ${relative(process.cwd(), args.out) || args.out}`);
  console.log(`  source      ${args.fromApi || relative(process.cwd(), args.fromSql)}`);
  console.log(`  products    ${catalog.products.length} published (${inStock} in stock, ${withImage} with image, ${sold} with sales)`);
  console.log(`  categories  ${catalog.categories.map((c) => `${c.name} ${c.count}`).join(" · ")}`);
} catch (error) {
  console.error(`Catalogue build failed: ${error.message}`);
  process.exit(1);
}
