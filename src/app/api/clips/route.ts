import { NextResponse } from "next/server";
import { shiftsWithClip } from "@/lib/clips";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

// GET /api/clips?branch= — admins: ids of the shifts that have a saved video (for the mark on the table's video button).
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  try {
    return NextResponse.json({ success: true, ids: await shiftsWithClip(branch) });
  } catch (error) {
    console.error("Clip list failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}
