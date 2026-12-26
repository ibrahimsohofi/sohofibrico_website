import {
  Hammer,
  KeyRound,
  type LucideIcon,
  Nut,
  Package,
  PaintRoller,
  ShowerHead,
  FlaskConical,
  Zap,
} from "lucide-react";
import type { Product } from "./shop";

/**
 * Visual identity of each aisle ("rayon"). Colours are tuned to sit next to
 * the brand navy + safety orange instead of the manager app's raw palette.
 */
/** `on` is the readable text colour on top of a solid `color` band. */
export type AisleStyle = { icon: LucideIcon; color: string; code: string; on: string };

const LIGHT = "#fbfaf6";
const INK = "#0b2340";
const AISLES: Record<number, AisleStyle> = {
  2: { icon: ShowerHead, color: "#1d7486", code: "SAN", on: LIGHT },
  1: { icon: FlaskConical, color: "#5f7a2c", code: "DRG", on: LIGHT },
  6: { icon: Zap, color: "#e0a100", code: "ELC", on: INK },
  4: { icon: KeyRound, color: "#5d6873", code: "QNC", on: LIGHT },
  3: { icon: PaintRoller, color: "#d4471f", code: "PNT", on: LIGHT },
  5: { icon: Hammer, color: "#a8322d", code: "OUT", on: LIGHT },
  7: { icon: Nut, color: "#8f6a22", code: "VIS", on: LIGHT },
};
const FALLBACK_AISLES: AisleStyle[] = [
  { icon: Package, color: "#756e62", code: "DIV", on: LIGHT },
  { icon: Package, color: "#3f6a5c", code: "DIV", on: LIGHT },
];

/** CSS custom properties for an aisle, ready to spread into `style`. */
export const aisleVars = (categoryId: number | null | undefined) => {
  const a = aisleStyle(categoryId);
  return { "--aisle": a.color, "--aisle-on": a.on } as React.CSSProperties;
};

export const aisleStyle = (categoryId: number | null | undefined): AisleStyle =>
  (categoryId != null && AISLES[categoryId]) || FALLBACK_AISLES[Math.abs(categoryId ?? 0) % FALLBACK_AISLES.length];

/**
 * Pull a readable format out of a product name: "ENDUIT ATLAS 5KG" -> "5 KG",
 * "TIREFOND 8X70" -> "8×70", "ISOGRIS D 20 50M" -> "50 M".
 */
const UNIT_RE = /(\d+(?:[.,]\d+)?)\s?(KG|GR|G|ML|CL|LT|L|MM|CM|M2|M|W|V|A)(?![A-Z0-9])/i;
const DIM_RE = /(\d+(?:[.,]\d+)?)\s?[X×*]\s?(\d+(?:[.,]\d+)?)(?:\s?[X×*]\s?(\d+(?:[.,]\d+)?))?/i;
export function productSpec(name: string): string {
  const dim = name.match(DIM_RE);
  if (dim) return [dim[1], dim[2], dim[3]].filter(Boolean).join("×");
  const unit = name.match(UNIT_RE);
  if (unit) {
    const u = unit[2].toUpperCase();
    return `${unit[1]} ${u === "GR" ? "G" : u === "LT" ? "L" : u === "M2" ? "M²" : u}`;
  }
  return "";
}

/** Two-letter monogram used when the name carries no readable format. */
export function monogram(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !/^\d+$/.test(w));
  if (!words.length) return "SB";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

/** Paint, cable and fittings names often carry their colour. */
const SWATCHES: [RegExp, string][] = [
  [/\bNOIR/i, "#1d1d1f"],
  [/\bBLANC/i, "#f6f4ee"],
  [/\bROUGE/i, "#c62f25"],
  [/\bBLEU/i, "#2a5ba8"],
  [/\bVERT/i, "#2f8a4a"],
  [/\bJAUNE/i, "#f1c21b"],
  [/\bGRIS/i, "#8d9196"],
  [/\bMARRON/i, "#7a4a2a"],
  [/\bORANGE/i, "#f76b03"],
  [/\b(OR|DORE)\b/i, "#c9a43a"],
  [/\b(ARGENT|CHROME|INOX)/i, "#c4c8cc"],
  [/\bBEIGE/i, "#d8c6a3"],
];
export function productSwatch(name: string) {
  for (const [re, color] of SWATCHES) if (re.test(name)) return color;
  return "";
}

/** Deterministic pseudo-random 0..1 from an id, for subtle per-tile variation. */
export const seeded = (id: number) => {
  const x = Math.sin(id * 9301 + 49297) * 233280;
  return x - Math.floor(x);
};

export const isPaintLike = (p: Product) => p.category_id === 3;
