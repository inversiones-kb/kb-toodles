import { NextRequest, NextResponse } from "next/server";
import { ringClipper } from "@/lib/clipper-bell";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

// POST { branch } — makes the store's clipper ask the app what is pending right now (it also does it every hour).
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-clips-key");
  if (!key || key !== process.env.CLIPS_API_KEY) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { branch } = (await req.json().catch(() => ({}))) as { branch?: string };
  const b = BUSINESS_BRANCHES.find((x) => x === branch);
  if (!b) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  return NextResponse.json({ success: true, rung: await ringClipper(b) });
}
