import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { OUT_DAYS_SQL, SALES_6M_SQL, SEASON_SQL } from "@/lib/adn-inventory-queries";
import type { BusinessBranch } from "@/types/businessBranch.types";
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
