import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/require-admin";
import { computeSales, readSalesCache, writeSalesCache } from "@/lib/sales-cache";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/inventory/sales?branch= — { code: { n: sale lines, u: units, o: days out of stock, f/b: units a
// year ago } } over the last 6 months, admins only. Served from the copy the nightly job stores
// (/api/jobs/sales-cache); only if there is none yet is it computed here (slow, once).
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const cached = await readSalesCache(branch).catch(() => null);
    if (cached) return NextResponse.json({ success: true, sales: cached.sales, at: cached.at });
    const sales = await computeSales(branch);
    const at = await writeSalesCache(branch, sales).catch(() => Date.now());
    return NextResponse.json({ success: true, sales, at });
  } catch (error) {
    console.error("Sales fetch failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
