import { NextResponse } from "next/server";
import { alertBigExpense } from "@/lib/expense-alert";
import { userOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// POST { expense_id } — the cashier's screen calls it right after saving a large expense: push to the administrator.
export async function POST(request: Request) {
  const user = await userOf(request);
  if (!user) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const { expense_id } = (await request.json().catch(() => ({}))) as { expense_id?: string };
  if (!expense_id) return NextResponse.json({ success: false, message: "Falta el gasto" }, { status: 400 });
  try {
    const r = await alertBigExpense(expense_id, user);
    return r.ok ? NextResponse.json({ success: true, sent: r.sent }) : NextResponse.json({ success: false, message: r.message }, { status: r.status });
  } catch (error) {
    console.error("Expense alert failed", error);
    return NextResponse.json({ success: false, message: "No se pudo avisar" }, { status: 500 });
  }
}
