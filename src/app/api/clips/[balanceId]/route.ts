import { NextResponse } from "next/server";
import { ringClipper } from "@/lib/clipper-bell";
import { clipInfoFor, requestShiftClip } from "@/lib/clips";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// GET /api/clips/<register_balance id> — admins: what exists for that shift's count video: none, pending, or done with a one-hour link.
export async function GET(request: Request, { params }: { params: Promise<{ balanceId: string }> }) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { balanceId } = await params;
  try {
    return NextResponse.json({ success: true, clip: await clipInfoFor(balanceId) });
  } catch (error) {
    console.error("Clip link failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}

// POST /api/clips/<register_balance id> { force? } — admins: ask for that shift's video now (or cut it again with force).
export async function POST(request: Request, { params }: { params: Promise<{ balanceId: string }> }) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { balanceId } = await params;
  const { force } = (await request.json().catch(() => ({}))) as { force?: boolean };
  try {
    const r = await requestShiftClip(balanceId, force === true);
    if (!r.ok) return NextResponse.json({ success: false, message: r.message }, { status: 400 });
    return NextResponse.json({ success: true, rung: await ringClipper(r.branch) });
  } catch (error) {
    console.error("Clip request for shift failed", error);
    return NextResponse.json({ success: false, message: "No se pudo pedir" }, { status: 500 });
  }
}
