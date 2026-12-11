import { cleanName } from "./orders.utils";
import { normalize } from "./assistant";
import type { InventoryProduct } from "./inventory.utils";
import type { SalesInfo } from "./stock-minimums";

/** What the AI thinks a Colón product is in La Fría (`fria: null` = no twin there). Only codes: the rest comes from ADN. */
export type LinkSuggestion = { colon: string; fria: string | null; conf: "alta" | "media" | "baja"; why: string };

/**
 * Active = worth the administrator's time: it has stock, sold in the last 6 months or a reception note
 * brought it in during that time. The rest is mostly discontinued products that only add noise.
 */
export function isActive(p: InventoryProduct, sale: SalesInfo | undefined, now = Date.now()) {
  const since = new Date(now);
  since.setMonth(since.getMonth() - 6);
  return p.stock > 0 || (sale?.n ?? 0) >= 1 || !!(p.entry_date && p.entry_date >= since.toISOString().slice(0, 10));
}

/** "12D" -> 12 d, "50MT" -> 50 mt: numbers and letters apart, so "12D" can meet "12 DIGITOS". */
const tokensOf = (name: string) =>
  normalize(cleanName(name))
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Loose match: same token, or one is the start of the other ("d" ~ "digitos"); numbers must be equal. */
const same = (a: string, b: string) => a === b || (!/\d/.test(a + b) && (a.startsWith(b) || b.startsWith(a)));

/** The `limit` La Fría products that look most like this one by shared words. For the AI to choose from, not to decide. */
export function shortlist(p: InventoryProduct, others: { p: InventoryProduct; t: string[] }[], limit = 12) {
  const mine = tokensOf(p.name);
  return others
    .map(({ p: o, t }) => {
      const hits = mine.filter((a) => t.some((b) => same(a, b))).length;
      return { o, score: hits ? (hits / mine.length) * 0.6 + (hits / t.length) * 0.4 : 0 };
    })
    .filter((x) => x.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.o);
}

export const indexForShortlist = (list: InventoryProduct[]) => list.map((p) => ({ p, t: tokensOf(p.name) }));

const ARRIVAL_DAYS = 7;

/** Days between the two products' last reception, only when close: a shipment usually reaches both stores at once. */
export function arrivalGap(a: InventoryProduct, b: InventoryProduct) {
  if (!a.entry_date || !b.entry_date) return null;
  const days = Math.round(Math.abs(Date.parse(a.entry_date) - Date.parse(b.entry_date)) / 864e5);
  return days <= ARRIVAL_DAYS ? days : null;
}

/** Last resort, a "could be": somewhat similar name, price not too far, and received about the same days. */
export function byArrival(p: InventoryProduct, others: { p: InventoryProduct; t: string[] }[], limit = 3) {
  return shortlist(p, others.filter((o) => arrivalGap(p, o.p) !== null && o.p.price >= p.price / 2 && o.p.price <= p.price * 2), limit);
}

// Brands seen in both ADN catalogs (curated by hand: ADN has no brand field). Add new ones here.
const BRANDS = new Set(
  ("offiesco lili bernice eterna parchesito dwf doricolor leale m&y raymar escar lissia lehit vogue savital alive keraton " +
    "pelikan platino rolda chicco alicia diyon jbl grafi grafitos klipp magicolor sipega amapola meilis gipao marfil kores " +
    "mavi nirvana embajador gigo alident faraluz krs nailen feeling kotex delia sharpie higietex amy fady rexona slik nuala kat " +
    "davey dania palmer fenix bralex pointer pritt mongol norma scribe faber jirafa stanley carruso shein wincolor masglo " +
    "zp supermas juhnios bielixir valmy engol rendy colgate pantene ponds mennen veko triton merletto totto casio duracell oster arobell tommy lupita " +
    "kechika ck lucitex martincito pasarela inti intibella bioaqua dorco dersa axion jgb mk guardian nosotras").split(" "),
);
const ALIASES: Record<string, string> = { "m&e": "m&y", girafa: "jirafa", parchesitos: "parchesito", grafito: "grafi", grafitos: "grafi" };

function parts(name: string) {
  const clean = normalize(cleanName(name))
    .replace(/offi ?-? ?esc+o+/g, "offiesco")
    .replace(/ke-chika/g, "kechika")
    .replace(/super\+/g, "supermas");
  const words = clean.split(/[^a-z0-9&.]+/).filter(Boolean).map((w) => ALIASES[w] ?? w);
  const type = words.find((w) => !["imp", "d1", "yj", "mb"].includes(w)) ?? "";
  const measures = [...clean.matchAll(/\bx ?(\d+)\b|(\d+(?:\.\d+)?) ?(ml|grs?|g|cm|mm|mts?|oz|lts?|wt?s?)\b/g)]
    .map((m) => (m[1] ? `x${m[1]}` : `${m[2]}${m[3].replace(/^g.*/, "gr").replace(/^mt.*/, "mt").replace(/^lt.*/, "lt").replace(/^w.*/, "w")}`))
    .sort()
    .join(" ");
  const plain = words.filter((w) => !/\d/.test(w) && !BRANDS.has(w) && !["imp", "d1", "yj", "mb"].includes(w));
  return { type, plain, measures, brand: words.find((w) => BRANDS.has(w)) };
}

export const indexByBrand = (list: InventoryProduct[]) => list.map((p) => parts(p.name));

export const brandOf = (name: string) => parts(name).brand;

/**
 * The brand (and measure) when La Fría clearly has no twin: nothing of that kind and measure carries this
 * brand, nor comes without a brand (the name could just omit it). A hint for her to confirm, never automatic.
 */
export function missingBrand(p: InventoryProduct, others: ReturnType<typeof indexByBrand>) {
  const mine = parts(p.name);
  if (!mine.brand) return null;
  const maybe = others.some(
    (o) =>
      same(o.type, mine.type) &&
      o.measures === mine.measures &&
      (o.brand === mine.brand || (!o.brand && mine.plain.every((w) => o.plain.some((x) => same(w, x))))),
  );
  return maybe ? null : `${mine.type} ${mine.brand} ${mine.measures}`.trim().toUpperCase();
}
