import { NextRequest, NextResponse } from "next/server";
import { refreshSales } from "@/lib/sales-cache";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const maxDuration = 60;

// POST { branch, mode?: "fast" | "full" } — brings the branch's weekly sales history up to date from ADN and
// rewrites the copy the pages read (see src/lib/sales-cache.ts). n8n calls "fast" every few hours and
// "full" at night (n8n-workflows/kb-toodles/sales-cache-nightly.json); same key as the cash pull.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const { branch, mode } = (await req.json().catch(() => ({}))) as { branch?: string; mode?: string };
  const b = BUSINESS_BRANCHES.find((x) => x === branch);
  if (!b) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  const started = Date.now();
  try {
    const result = await refreshSales(b, mode === "full" ? "full" : "fast");
    return NextResponse.json({ success: true, branch: b, ...result, seconds: Math.round((Date.now() - started) / 1000) });
  } catch (error) {
    console.error("Sales cache job failed", error);
    return NextResponse.json({ success: false, message: "No se pudo calcular" }, { status: 502 });
  }
}
