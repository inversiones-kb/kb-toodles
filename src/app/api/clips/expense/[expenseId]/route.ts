import { NextResponse } from "next/server";
import { ringClipper } from "@/lib/clipper-bell";
import { expenseClipInfo, requestExpenseClip } from "@/lib/clips";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// GET /api/clips/expense/<expense id> — admins: the video of that expense: none, pending, or done with a one-hour link.
export async function GET(request: Request, { params }: { params: Promise<{ expenseId: string }> }) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { expenseId } = await params;
  try {
    return NextResponse.json({ success: true, clip: await expenseClipInfo(expenseId) });
  } catch (error) {
    console.error("Expense clip link failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}

// POST /api/clips/expense/<expense id> { force? } — admins: ask for that expense's video now (or cut it again with force).
export async function POST(request: Request, { params }: { params: Promise<{ expenseId: string }> }) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { expenseId } = await params;
  const { force } = (await request.json().catch(() => ({}))) as { force?: boolean };
  try {
    const r = await requestExpenseClip(expenseId, force === true);
    if (!r.ok) return NextResponse.json({ success: false, message: r.message }, { status: 400 });
    return NextResponse.json({ success: true, rung: await ringClipper(r.branch) });
  } catch (error) {
    console.error("Expense clip request failed", error);
    return NextResponse.json({ success: false, message: "No se pudo pedir" }, { status: 500 });
  }
}
