import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { OUT_DAYS_SQL, SALES_6M_SQL, SEASON_SQL } from "@/lib/adn-inventory-queries";
import { isAdminRequest } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import type { SalesInfo } from "@/utils/stock-minimums";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const COLLECTION = "sales_cache";
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const CHUNK = 1500; // codes per document: a Firestore document holds at most 1 MiB

type Sales = Record<string, SalesInfo>;

// The out-of-stock and season queries take ~40 s together, so the result is kept in Firestore for
// 6 hours and shared by every visit; ?refresh=1 recomputes it.
async function readCache(branch: BusinessBranch): Promise<Sales | null> {
  if (!adminDb) return null;
  const meta = (await adminDb.collection(COLLECTION).doc(branch).get()).data();
  if (!meta || Date.now() - meta.at > MAX_AGE_MS) return null;
  const docs = await adminDb.getAll(...Array.from({ length: meta.chunks }, (_, i) => adminDb!.collection(COLLECTION).doc(`${branch}_${i}`)));
  const sales: Sales = {};
  for (const d of docs) {
    if (d.data()?.at !== meta.at) return null; // a refresh was writing: recompute rather than mix
    Object.assign(sales, d.data()?.sales);
  }
  return sales;
}

async function writeCache(branch: BusinessBranch, sales: Sales) {
  if (!adminDb) return;
  const at = Date.now();
  const entries = Object.entries(sales);
  const chunks = Math.max(1, Math.ceil(entries.length / CHUNK));
  await Promise.all(
    Array.from({ length: chunks }, (_, i) =>
      adminDb!.collection(COLLECTION).doc(`${branch}_${i}`).set({ at, sales: Object.fromEntries(entries.slice(i * CHUNK, (i + 1) * CHUNK)) }),
    ),
  );
  await adminDb.collection(COLLECTION).doc(branch).set({ at, chunks });
}

async function compute(branch: BusinessBranch): Promise<Sales> {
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

// GET /api/inventory/sales?branch=&refresh=1 — { code: { n: sale lines, u: units, o: days out of stock,
// f/b: units a year ago (see SEASON_SQL) } } over the last 6 months, admins only.
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const q = new URL(request.url).searchParams;
  const branch = q.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const cached = q.get("refresh") ? null : await readCache(branch).catch(() => null);
    if (cached) return NextResponse.json({ success: true, sales: cached, cached: true });
    const sales = await compute(branch);
    await writeCache(branch, sales).catch((e) => console.error("Sales cache write failed", e));
    return NextResponse.json({ success: true, sales });
  } catch (error) {
    console.error("Sales fetch failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
