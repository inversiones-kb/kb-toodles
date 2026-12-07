import { NextResponse } from "next/server";
import { adnQuery } from "@/lib/adn";
import { OUT_DAYS_SQL, SALES_6M_SQL } from "@/lib/adn-inventory-queries";
import { isAdminRequest } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/inventory/sales?branch= — { code: { n: sale lines, u: units, o: days out of stock } } over the last 6 months, admins only.
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    // Days out of stock refine the pace; without them (slow or failed) the plain pace still works.
    const [rows, out] = await Promise.all([adnQuery(branch, SALES_6M_SQL), adnQuery(branch, OUT_DAYS_SQL).catch(() => [])]);
    const outDays = new Map(out.map((r) => [String(r.code), Number(r.out_days)]));
    return NextResponse.json({
      success: true,
      sales: Object.fromEntries(rows.map((r) => [String(r.code), { n: Number(r.n), u: Number(r.units), o: outDays.get(String(r.code)) ?? 0 }])),
    });
  } catch (error) {
    console.error("Sales fetch failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
