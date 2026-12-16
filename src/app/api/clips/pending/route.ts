import { NextRequest, NextResponse } from "next/server";
import { pendingClips } from "@/lib/clips";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

// GET ?branch= — the store's clipper asks which windows of mismatched shifts it still has to cut and upload.
// Own key (CLIPS_API_KEY), not the ingest one: the store machine can only do this.
export async function GET(req: NextRequest) {
  const key = req.headers.get("x-clips-key");
  if (!key || key !== process.env.CLIPS_API_KEY) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const branch = BUSINESS_BRANCHES.find((b) => b === new URL(req.url).searchParams.get("branch"));
  if (!branch) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  try {
    return NextResponse.json({ success: true, jobs: await pendingClips(branch) });
  } catch (error) {
    console.error("Clips pending failed", error);
    return NextResponse.json({ success: false, message: "No se pudo calcular" }, { status: 500 });
  }
}
