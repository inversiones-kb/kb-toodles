import { NextResponse } from "next/server";
import { expenseClipMarks } from "@/lib/clips";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// GET /api/clips/expense?shift=<register_balance id> — admins: which of that shift's expenses have a video (done / pending).
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const shift = new URL(request.url).searchParams.get("shift");
  if (!shift) return NextResponse.json({ success: false, message: "Falta el turno" }, { status: 400 });
  try {
    return NextResponse.json({ success: true, marks: await expenseClipMarks(shift) });
  } catch (error) {
    console.error("Expense clip marks failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}
