import { type Category, type Product, normalize, tokenize } from "./shop";

/**
 * Pre-normalised search fields per product. Built once per catalogue so each
 * keystroke only does cheap string checks (accents, Arabic diacritics, alef
 * variants and case are already folded by `normalize`).
 */
export type SearchEntry = {
  product: Product;
  name: string;
  nameWords: string[];
  brand: string;
  category: string;
  description: string;
};

export function buildSearchIndex(products: Product[], categories: Category[]): SearchEntry[] {
  const cats = new Map(categories.map((c) => [c.id, normalize(`${c.name} ${c.name_ar || ""}`)]));
  return products.map((product) => {
    const name = normalize(`${product.name} ${product.name_ar || ""}`);
    return {
      product,
      name,
      nameWords: name.split(" "),
      brand: normalize(product.brand || ""),
      category: cats.get(product.category_id ?? -1) || "",
      description: normalize(`${product.description || ""} ${product.description_ar || ""}`),
    };
  });
}

/** Light French plural folding: "robinets" also matches "robinet". */
const variants = (token: string) =>
  token.length > 3 && /[sx]$/.test(token) ? [token, token.slice(0, -1)] : [token];

function tokenScore(entry: SearchEntry, token: string) {
  let best = 0;
  for (const v of variants(token)) {
    if (entry.nameWords.includes(v)) best = Math.max(best, 30);
    else if (entry.nameWords.some((word) => word.startsWith(v))) best = Math.max(best, 20);
    else if (entry.name.includes(v)) best = Math.max(best, 12);
    else if (entry.brand.includes(v)) best = Math.max(best, 9);
    else if (entry.category.includes(v)) best = Math.max(best, 6);
    else if (entry.description.includes(v)) best = Math.max(best, 3);
  }
  return best;
}

/** 0 = no match (every token must match somewhere); higher = more relevant. */
export function scoreEntry(entry: SearchEntry, tokens: string[], phrase: string) {
  let total = 0;
  for (const token of tokens) {
    const score = tokenScore(entry, token);
    if (!score) return 0;
    total += score;
  }
  if (phrase && entry.name.startsWith(phrase)) total += 25;
  else if (phrase && tokens.length > 1 && entry.name.includes(phrase)) total += 12;
  return total;
}

/** Ranked matches for a free-text query (in-stock and best-selling first on ties). */
export function searchProducts(index: SearchEntry[], query: string): Product[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];
  const phrase = tokens.join(" ");
  const scored: { p: Product; s: number }[] = [];
  for (const entry of index) {
    const s = scoreEntry(entry, tokens, phrase);
    if (s) scored.push({ p: entry.product, s });
  }
  scored.sort(
    (a, b) =>
      b.s - a.s || Number(b.p.stock > 0) - Number(a.p.stock > 0) || (b.p.sold || 0) - (a.p.sold || 0),
  );
  return scored.map((x) => x.p);
}

/** A tidy slider scale for the highest price in view. */
export function priceScale(max: number) {
  const step = max <= 100 ? 1 : max <= 500 ? 5 : max <= 2000 ? 10 : 50;
  return { step, ceiling: Math.max(step, Math.ceil(max / step) * step) };
}
