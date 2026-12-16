import { NextResponse } from "next/server";
import { clipInfoFor } from "@/lib/clips";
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
