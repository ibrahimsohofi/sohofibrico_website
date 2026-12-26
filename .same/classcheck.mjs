import fs from "node:fs";
import path from "node:path";

const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk("src").filter((f) => f.endsWith(".tsx"));
const css = walk("src")
  .filter((f) => f.endsWith(".css"))
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n");
const defined = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const skip = new Set(["is", "className", "true", "false", "undefined", "ar", "fr", "info", "warn", "page", "view"]);
const missing = {};
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const chunks = [
    ...[...src.matchAll(/className=\"([^\"]+)\"/g)].map((m) => m[1]),
    ...[...src.matchAll(/className=\{`([^`]+)`\}/g)].map((m) => m[1]),
    ...[...src.matchAll(/className = \"([^\"]+)\"/g)].map((m) => m[1]),
    ...[...src.matchAll(/className=\{([^}]+)\}/g)].map((m) => (m[1].match(/"([^"]*)"/g) || []).join(" ")),
  ];
  for (const s of chunks) {
    const literals = s.replace(/\$\{[^}]*\}/g, " ").match(/[a-zA-Z][\w-]*/g) || [];
    for (const c of literals) {
      if (skip.has(c)) continue;
      if (!defined.has(c)) {
        if (!missing[f]) missing[f] = new Set();
        missing[f].add(c);
      }
    }
  }
}
for (const [f, s] of Object.entries(missing)) console.log(`${f}: ${[...s].join(" ")}`);
