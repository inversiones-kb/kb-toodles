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

/**
 * Weeks in which the whole branch registered (almost) nothing: the store or the sales system was down,
 * or the data is missing. They must not count as weeks in which each product simply did not sell.
 * The current week is partial, so it is never marked.
 */
export function deadWeeks(history: History, nowWeek: number): Set<number> {
  const lines = new Map<number, number>();
  for (const { h } of Object.values(history)) {
    for (let i = 0; i < h.length; i += 3) lines.set(h[i], (lines.get(h[i]) ?? 0) + h[i + 2]);
  }
  const dead = new Set<number>();
  if (!lines.size) return dead;
  const sorted = [...lines.values()].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length / 2)] * 0.1;
  for (let w = Math.min(...lines.keys()); w < nowWeek; w++) if ((lines.get(w) ?? 0) < floor) dead.add(w);
  return dead;
}

/** What the minimums use: the last 26 weeks (about 6 months, this week included) plus last year's season. */
export function deriveSales(entry: HistEntry, nowWeek: number, dead: Set<number> = new Set()): SalesInfo | null {
  const from = nowWeek - 25;
  const [units, n] = sum(entry.h, 2, from, nowWeek);
  if (n <= 0) return null;
  const deadIn = (a: number, z: number) => [...dead].filter((w) => w >= a && w <= z).length;
  // Weeks the store was closed leave the pace entirely: neither their time nor the few sales they may
  // hold (a reopening week) count.
  let u = units;
  for (const w of dead) if (w >= from && w <= nowWeek) u -= sum(entry.h, 2, w, w)[0];
  // Days out of stock, without the ones that fall in closed weeks (counted once, as closed). An entry is
  // [week it started, days], so it is taken to start that Monday.
  let o = 7 * deadIn(from, nowWeek);
  for (let i = 0; entry.o && i < entry.o.length; i += 2) {
    const [week, days] = [entry.o[i], entry.o[i + 1]];
    if (week < from || week > nowWeek) continue;
    let closed = 0;
    for (const w of dead) closed += Math.max(0, Math.min(week * 7 + days, w * 7 + 7) - Math.max(week * 7, w * 7));
    o += Math.max(0, days - closed);
  }
  // Each window is scaled up to its full length when it has dead weeks.
  const scaled = (from: number, to: number) => {
    const length = to - from + 1;
    const live = length - deadIn(from, to);
    return live > 0 ? (sum(entry.h, 2, from, to)[0] * length) / live : 0;
  };
  const f = scaled(nowWeek - 52, nowWeek - 47);
  const b = scaled(nowWeek - 78, nowWeek - 53);
  return { n, u, o, ...(f + b > 0 ? { f, b } : {}) };
}
