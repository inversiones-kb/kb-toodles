import { NextRequest, NextResponse } from "next/server";
import { computeSales, writeSalesCache } from "@/lib/sales-cache";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const maxDuration = 60;

// POST { branch } — recomputes the branch's sales from ADN and stores them (see src/lib/sales-cache.ts).
// Called at night by n8n (n8n-workflows/kb-toodles/sales-cache-nightly.json); same key as the cash pull.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const { branch } = (await req.json().catch(() => ({}))) as { branch?: string };
  const b = BUSINESS_BRANCHES.find((x) => x === branch);
  if (!b) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  const started = Date.now();
  try {
    const sales = await computeSales(b);
    await writeSalesCache(b, sales);
    return NextResponse.json({ success: true, branch: b, products: Object.keys(sales).length, seconds: Math.round((Date.now() - started) / 1000) });
  } catch (error) {
    console.error("Sales cache job failed", error);
    return NextResponse.json({ success: false, message: "No se pudo calcular" }, { status: 502 });
  }
}
