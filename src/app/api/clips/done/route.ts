import { NextRequest, NextResponse } from "next/server";
import { finishClip } from "@/lib/clips";

// POST { id, bytes } or { id, error } — the clipper reports each window it handled.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-clips-key");
  if (!key || key !== process.env.CLIPS_API_KEY) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { id, bytes, error } = (await req.json().catch(() => ({}))) as { id?: string; bytes?: number; error?: string };
  if (!id) return NextResponse.json({ success: false, message: "Falta id" }, { status: 400 });
  try {
    const ok = await finishClip(id, { bytes, error });
    return NextResponse.json({ success: ok }, { status: ok ? 200 : 404 });
  } catch (e) {
    console.error("Clips done failed", e);
    return NextResponse.json({ success: false, message: "No se pudo guardar" }, { status: 500 });
  }
}
