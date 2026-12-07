import type { SalesInfo } from "./stock-minimums";

// Weekly sales history per product, kept in our own database so the minimums do not depend on the
// system that sold the goods. Weeks are numbered from Monday 1970-01-05; each product keeps flat
// numbers: `h` = [week, units, lines, ...] and `o` = [week, days out of stock, ...].

export type HistEntry = { h: number[]; o?: number[] };
export type History = Record<string, HistEntry>;

/** Two years of weeks. */
export const KEEP_WEEKS = 104;
const MONDAY = Date.UTC(1970, 0, 5);
const WEEK_MS = 7 * 864e5;

// Firestore indexes every array element (40,000 entries per document at most), so a product is stored as
// ONE string: "week,units,lines,..." then "|" then "week,days,...".
export const encodeEntry = (e: HistEntry) => `${e.h.join(",")}|${(e.o ?? []).join(",")}`;
export function decodeEntry(text: string): HistEntry {
  const [h, o = ""] = text.split("|");
  const nums = (s: string) => (s ? s.split(",").map(Number) : []);
  return { h: nums(h), ...(o ? { o: nums(o) } : {}) };
}

export const weekOfDay = (day: string) => Math.floor((Date.parse(`${day}T00:00:00Z`) - MONDAY) / WEEK_MS);
export const dayOfWeek = (week: number) => new Date(MONDAY + week * WEEK_MS).toISOString().slice(0, 10);

function sum(flat: number[] | undefined, width: number, from: number, to: number): number[] {
  const out = new Array<number>(width).fill(0);
  for (let i = 0; flat && i < flat.length; i += width + 1) {
    if (flat[i] < from || flat[i] > to) continue;
    for (let k = 0; k < width; k++) out[k] += flat[i + 1 + k];
  }
  return out;
}

/** Keeps the weeks before `from` (and not older than `minWeek`) and adds the new rows ([week, ...values]). */
function replace(flat: number[] | undefined, width: number, from: number, rows: number[][], minWeek: number): number[] {
  const out: number[] = [];
  for (let i = 0; flat && i < flat.length; i += width + 1) {
    if (flat[i] >= minWeek && flat[i] < from) out.push(...flat.slice(i, i + width + 1));
  }
  return [...out, ...rows.flat()];
}

/** Sales of the weeks from `from` on are replaced by `rows` ([week, units, lines]); null if nothing is left. */
export function replaceSales(entry: HistEntry | undefined, from: number, rows: number[][], minWeek: number): HistEntry | null {
  const h = replace(entry?.h, 2, from, rows, minWeek);
  const o = replace(entry?.o, 1, Infinity, [], minWeek); // only prunes
  return h.length || o.length ? { h, ...(o.length ? { o } : {}) } : null;
}

/** Days out of stock of the weeks from `from` on are replaced by `rows` ([week, days]); null if nothing is left. */
export function replaceOut(entry: HistEntry | undefined, from: number, rows: number[][], minWeek: number): HistEntry | null {
  const o = replace(entry?.o, 1, from, rows, minWeek);
  const h = entry?.h ?? [];
  return h.length || o.length ? { h, ...(o.length ? { o } : {}) } : null;
}

/** What the minimums use: the last 26 weeks (about 6 months, this week included) plus last year's season. */
export function deriveSales(entry: HistEntry, nowWeek: number): SalesInfo | null {
  const [u, n] = sum(entry.h, 2, nowWeek - 25, nowWeek);
  if (n <= 0) return null;
  const [o] = sum(entry.o, 1, nowWeek - 25, nowWeek);
  // The 6 weeks starting today's week a year ago, and the 26 weeks before them.
  const f = sum(entry.h, 2, nowWeek - 52, nowWeek - 47)[0];
  const b = sum(entry.h, 2, nowWeek - 78, nowWeek - 53)[0];
  return { n, u, o, ...(f + b > 0 ? { f, b } : {}) };
}
