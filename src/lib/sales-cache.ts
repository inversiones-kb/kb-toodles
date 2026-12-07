import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { OUT_DAYS_SQL, OUT_DAYS_WEEKLY_SQL, SALES_6M_SQL, SEASON_SQL, WEEKLY_SALES_SQL } from "@/lib/adn-inventory-queries";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { dayOfWeek, deadWeeks, decodeEntry, deriveSales, encodeEntry, type History, KEEP_WEEKS, replaceOut, replaceSales, weekOfDay } from "@/utils/sales-history";
import type { SalesInfo } from "@/utils/stock-minimums";

export type Sales = Record<string, SalesInfo>;

const COLLECTION = "sales_cache";
const CHUNK = 1500; // codes per document: a Firestore document holds at most 1 MiB

/**
 * Every product's sales over 6 months: lines and units, days out of stock, and what it sold a year
 * ago (for the season). Heavy on ADN (~40 s), so it is computed by a nightly job and stored in
 * Firestore; pages only read the stored copy.
 */
export async function computeSales(branch: BusinessBranch): Promise<Sales> {
  // Days out of stock and last year's season refine the pace; without them the plain pace still works.
  const [rows, out, season] = await Promise.all([
    adnQuery(branch, SALES_6M_SQL),
    adnQuery(branch, OUT_DAYS_SQL).catch(() => []),
    adnQuery(branch, SEASON_SQL).catch(() => []),
  ]);
  const lastYear = new Map(season.map((r) => [String(r.code), { f: Number(r.f), b: Number(r.b) }]));
  const outDays = new Map(out.map((r) => [String(r.code), Number(r.out_days)]));
  return Object.fromEntries(
    rows.map((r) => [String(r.code), { n: Number(r.n), u: Number(r.units), o: outDays.get(String(r.code)) ?? 0, ...lastYear.get(String(r.code)) }]),
  );
}

/** The stored copy and when it was computed (ms), or null if there is none yet. */
export async function readSalesCache(branch: BusinessBranch): Promise<{ sales: Sales; at: number } | null> {
  const db = adminDb;
  if (!db) return null;
  const meta = (await db.collection(COLLECTION).doc(branch).get()).data();
  if (!meta) return null;
  const docs = await db.getAll(...Array.from({ length: meta.chunks }, (_, i) => db.collection(COLLECTION).doc(`${branch}_${i}`)));
  const sales: Sales = {};
  for (const d of docs) {
    if (d.data()?.at !== meta.at) return null; // a refresh was writing: don't mix two versions
    Object.assign(sales, d.data()?.sales);
  }
  return { sales, at: meta.at };
}

export async function writeSalesCache(branch: BusinessBranch, sales: Sales) {
  const db = adminDb;
  if (!db) throw new Error("Firestore unavailable");
  const at = Date.now();
  const entries = Object.entries(sales);
  const chunks = Math.max(1, Math.ceil(entries.length / CHUNK));
  await Promise.all(
    Array.from({ length: chunks }, (_, i) =>
      db.collection(COLLECTION).doc(`${branch}_${i}`).set({ at, sales: Object.fromEntries(entries.slice(i * CHUNK, (i + 1) * CHUNK)) }),
    ),
  );
  await db.collection(COLLECTION).doc(branch).set({ at, chunks });
  return at;
}

// ---- Our own weekly sales history (two years), the source of the minimums ----
//
// Firestore `sales_history`: `{branch}` meta `{at, chunks}` and `{branch}_{i}` chunks `{at, p: {code: encoded entry}}`
// (800 products each, under the 1 MiB document limit). The jobs keep it current with small ADN queries
// (the last weeks only) and derive the `sales_cache` copy the pages read from it. Only the two query
// helpers below talk to the sales system: a new system means rewriting them, not the history.

const HISTORY = "sales_history";
const HISTORY_CHUNK = 800;

export async function readHistory(branch: BusinessBranch): Promise<History | null> {
  const db = adminDb;
  if (!db) return null;
  const meta = (await db.collection(HISTORY).doc(branch).get()).data();
  if (!meta) return null;
  const docs = await db.getAll(...Array.from({ length: meta.chunks }, (_, i) => db.collection(HISTORY).doc(`${branch}_${i}`)));
  const history: History = {};
  for (const d of docs) {
    if (d.data()?.at !== meta.at) return null; // a write was in progress: don't mix two versions
    for (const [code, text] of Object.entries(d.data()?.p ?? {})) history[code] = decodeEntry(String(text));
  }
  return history;
}

export async function writeHistory(branch: BusinessBranch, history: History) {
  const db = adminDb;
  if (!db) throw new Error("Firestore unavailable");
  const at = Date.now();
  const codes = Object.keys(history).sort();
  const chunks = Math.max(1, Math.ceil(codes.length / HISTORY_CHUNK));
  await Promise.all(
    Array.from({ length: chunks }, (_, i) =>
      db
        .collection(HISTORY)
        .doc(`${branch}_${i}`)
        .set({ at, p: Object.fromEntries(codes.slice(i * HISTORY_CHUNK, (i + 1) * HISTORY_CHUNK).map((c) => [c, encodeEntry(history[c])])) }),
    ),
  );
  await db.collection(HISTORY).doc(branch).set({ at, chunks });
}

const today = () => caracasDay(new Date());

// ADN: units and lines per product and week in [from, to) (weeks as in src/utils/sales-history.ts).
async function fetchWeeklySales(branch: BusinessBranch, fromWeek: number, toDay: string) {
  const rows = await adnQuery(branch, WEEKLY_SALES_SQL, [dayOfWeek(fromWeek), toDay]);
  return rows.map((r) => ({ code: String(r.code), week: Number(r.wk), units: Number(r.units), lines: Number(r.n) }));
}

// ADN: days each product had no stock, by week, over the last 6 months.
async function fetchOutDays(branch: BusinessBranch) {
  const rows = await adnQuery(branch, OUT_DAYS_WEEKLY_SQL);
  return rows.map((r) => ({ code: String(r.code), week: Number(r.wk), days: Number(r.out_days) }));
}

const deriveAll = (history: History, nowWeek: number): Sales => {
  const sales: Sales = {};
  const dead = deadWeeks(history, nowWeek);
  for (const [code, entry] of Object.entries(history)) {
    const info = deriveSales(entry, nowWeek, dead);
    if (info) sales[code] = info;
  }
  return sales;
};

/**
 * Brings the history up to date and rewrites the copy the pages read. "fast": the last 2 weeks of sales
 * (one small ADN query, run every few hours). "full": the last 8 weeks (late corrections) plus the days
 * out of stock of the last 6 months (the heavy one, nightly). Without a history yet it falls back to
 * the old whole-window calculation until the backfill runs.
 */
export async function refreshSales(branch: BusinessBranch, mode: "fast" | "full") {
  const history = await readHistory(branch);
  if (!history) {
    const sales = await computeSales(branch);
    await writeSalesCache(branch, sales);
    return { source: "adn-window", products: Object.keys(sales).length };
  }
  const nowWeek = weekOfDay(today());
  const minWeek = nowWeek - KEEP_WEEKS + 1;
  const from = nowWeek - (mode === "full" ? 7 : 1);
  const sold = await fetchWeeklySales(branch, from, dayOfWeek(nowWeek + 1));
  const byCode = new Map<string, number[][]>();
  for (const r of sold) byCode.set(r.code, [...(byCode.get(r.code) ?? []), [r.week, r.units, r.lines]]);
  const next: History = {};
  for (const code of new Set([...Object.keys(history), ...byCode.keys()])) {
    const entry = replaceSales(history[code], from, byCode.get(code) ?? [], minWeek);
    if (entry) next[code] = entry;
  }
  if (mode === "full") {
    const out = await fetchOutDays(branch);
    const outBy = new Map<string, number[][]>();
    for (const r of out) outBy.set(r.code, [...(outBy.get(r.code) ?? []), [r.week, r.days]]);
    for (const code of new Set([...Object.keys(next), ...outBy.keys()])) {
      const entry = replaceOut(next[code], nowWeek - 26, outBy.get(code) ?? [], minWeek);
      if (entry) next[code] = entry;
      else delete next[code];
    }
  }
  await writeHistory(branch, next);
  const sales = deriveAll(next, nowWeek);
  await writeSalesCache(branch, sales);
  return { source: "history", mode, products: Object.keys(sales).length, tracked: Object.keys(next).length };
}

/**
 * One-time load of the whole history (two years) from the sales system, 8 weeks per query so none
 * reaches the agent's row cap. Heavy on ADN: run it off-peak, from a script (scripts/sales-backfill.ts).
 */
export async function backfillSales(branch: BusinessBranch, log: (msg: string) => void = () => {}) {
  const nowWeek = weekOfDay(today());
  const first = nowWeek - KEEP_WEEKS + 1;
  const byCode = new Map<string, number[][]>();
  for (let from = first; from <= nowWeek; from += 8) {
    const to = Math.min(from + 8, nowWeek + 1);
    const rows = await fetchWeeklySales(branch, from, dayOfWeek(to));
    for (const r of rows) byCode.set(r.code, [...(byCode.get(r.code) ?? []), [r.week, r.units, r.lines]]);
    log(`semanas ${from}-${to - 1}: ${rows.length} filas`);
    await new Promise((r) => setTimeout(r, 1500)); // do not hammer the live ADN server
  }
  const history: History = {};
  for (const [code, rows] of byCode) history[code] = { h: rows.flat() };
  const out = await fetchOutDays(branch);
  for (const r of out) {
    const entry = (history[r.code] ??= { h: [] });
    entry.o = [...(entry.o ?? []), r.week, r.days];
  }
  await writeHistory(branch, history);
  await writeSalesCache(branch, deriveAll(history, nowWeek));
  return { products: Object.keys(history).length };
}
