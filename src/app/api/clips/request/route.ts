import { NextRequest, NextResponse } from "next/server";
import { ringClipper } from "@/lib/clipper-bell";
import { requestClip } from "@/lib/clips";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { MAX_MANUAL_CLIP_MS, parseWhen } from "@/utils/clips";

// POST { branch, channel, start, end } — ask for the video of any camera and past window (at most 30 min), e.g.
// "2026-12-16 15:00" (Caracas clock) or ISO with offset. The store's clipper cuts and uploads it on its next run.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-clips-key");
  if (!key || key !== process.env.CLIPS_API_KEY) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { branch?: string; channel?: number; start?: string; end?: string };
  const branch = BUSINESS_BRANCHES.find((x) => x === b.branch);
  const start = parseWhen(String(b.start ?? ""));
  const end = parseWhen(String(b.end ?? ""));
  const ok = branch && Number.isInteger(b.channel) && b.channel! > 0 && end > start && +end - +start <= MAX_MANUAL_CLIP_MS && +end <= Date.now();
  if (!ok) return NextResponse.json({ success: false, message: "Datos inválidos: sucursal, canal, y una ventana pasada de máximo 30 min" }, { status: 400 });
  try {
    const id = await requestClip(branch, b.channel!, start, end);
    return NextResponse.json({ success: true, id, rung: await ringClipper(branch) });
  } catch (error) {
    console.error("Clip request failed", error);
    return NextResponse.json({ success: false, message: "No se pudo guardar" }, { status: 500 });
  }
}
