import { NextResponse } from "next/server";
import { clipUrlFor } from "@/lib/clips";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// GET /api/clips/<register_balance id> — admins: a one-hour link to the video of that shift's count, or clip: null.
export async function GET(request: Request, { params }: { params: Promise<{ balanceId: string }> }) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { balanceId } = await params;
  try {
    return NextResponse.json({ success: true, clip: await clipUrlFor(balanceId) });
  } catch (error) {
    console.error("Clip link failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}
