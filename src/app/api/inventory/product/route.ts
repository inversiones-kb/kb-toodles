import { NextResponse } from "next/server";
import { adnQuery } from "@/lib/adn";
import { PRODUCT_ENTRIES_SQL, PRODUCT_MONTHLY_SQL, PRODUCT_OUT_DAYS_SQL, PRODUCT_SUMMARY_SQL } from "@/lib/adn-inventory-queries";
import { isAdminRequest } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type ProductStats = {
  months: { month: string; units: number; lines: number }[];
  units6: number;
  lines6: number;
  last_sale: string | null;
  /** Days with no stock in the last 6 months. */
  out_days: number;
  entries: { date: string; supplier: string | null; qty: number }[];
};

// GET /api/inventory/product?branch=&code= — one product's sales by month and latest entries, admins only.
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const q = new URL(request.url).searchParams;
  const branch = q.get("branch") as BusinessBranch;
  const code = q.get("code") ?? "";
  if (!BUSINESS_BRANCHES.includes(branch) || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  }
  try {
    const [monthly, summary, entries, out] = await Promise.all([
      adnQuery(branch, PRODUCT_MONTHLY_SQL, [code]),
      adnQuery(branch, PRODUCT_SUMMARY_SQL, [code]),
      adnQuery(branch, PRODUCT_ENTRIES_SQL, [code]),
      adnQuery(branch, PRODUCT_OUT_DAYS_SQL, [code, code]).catch(() => []),
    ]);
    const s = summary[0] ?? {};
    const stats: ProductStats = {
      months: monthly.map((r) => ({ month: String(r.month), units: Number(r.units), lines: Number(r.n) })),
      units6: Number(s.units6 ?? 0),
      lines6: Number(s.lines6 ?? 0),
      last_sale: s.last_sale ? String(s.last_sale) : null,
      out_days: Number(out[0]?.out_days ?? 0),
      entries: entries.map((r) => ({ date: String(r.date), supplier: r.supplier ? String(r.supplier).trim() : null, qty: Number(r.qty) })),
    };
    return NextResponse.json({ success: true, stats });
  } catch (error) {
    console.error("Product stats failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
