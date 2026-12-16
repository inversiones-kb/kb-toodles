import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { type Attendance, onLunch } from "@/lib/attendance";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { LATE_TOLERANCE_MIN, caracasTime } from "@/utils/payroll";

// What the day sheet shows for today at a glance: arrival, the money they came with, their own expenses, lunch and the exit hour.
function detail(a: Attendance) {
  const b = a.breaks?.[a.breaks.length - 1];
  const ex = (a.expenses ?? []).reduce((t, x) => t + x.amount, 0);
  return {
    ...(a.arrival ? { ar: a.arrival } : {}),
    ...(a.cash_in != null ? { ci: a.cash_in } : {}),
    ...(a.expenses?.length ? { ex, en: a.expenses.length } : {}),
    ...(b ? { lo: caracasTime(new Date(b.out_at)), ...(b.back_at ? { lk: caracasTime(new Date(b.back_at)) } : {}) } : {}),
    ...(a.leave ? { lv: a.leave } : {}),
  };
}

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// GET ?branch=&from=&to= — the store's attendance notebook: every person, and for each day only what the sheet shows
// (came / late / absent / rest). One query by date range, the store is filtered in memory to avoid a composite index.
export async function GET(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const url = new URL(request.url);
  const branch = z.enum(BUSINESS_BRANCHES).safeParse(url.searchParams.get("branch"));
  const from = date.safeParse(url.searchParams.get("from"));
  const to = date.safeParse(url.searchParams.get("to"));
  if (!branch.success || !from.success || !to.success) return fail("Datos inválidos", 400);
  if (!mayUseBranch(staff, branch.data)) return fail("No autorizado", 403);

  const [people, marks] = await Promise.all([
    adminDb.collection("employees").where("branch", "==", branch.data).where("is_deleted", "==", false).get(),
    adminDb.collection("attendance").where("date", ">=", from.data).where("date", "<=", to.data).get(),
  ]);
  const days: Record<string, Record<string, { s: Attendance["status"]; in: boolean; on: boolean; late: boolean; j: boolean; rv: boolean; lunch: boolean; ar?: string; ci?: number; ex?: number; en?: number; lo?: string; lk?: string; lv?: string }>> = {};
  for (const d of marks.docs) {
    const a = d.data() as Attendance;
    if (a.branch !== branch.data) continue;
    (days[a.employee_id] ??= {})[a.date] = { s: a.status, in: !!a.in_at, on: !!a.in_at && !a.leave, lunch: onLunch(a), rv: a.cash_diff != null && a.cash_diff !== 0 && !a.cash_reviewed, late: (a.late_min ?? 0) > LATE_TOLERANCE_MIN, j: !!a.justified, ...detail(a) };
  }
  const employees = people.docs
    .filter((d) => !["TERMINATED", "SUSPENDED"].includes(d.data().status) && d.data().in_payroll !== false)
    .map((d) => ({ id: d.id, name: `${d.data().name ?? ""} ${d.data().last_name ?? ""}`.trim(), shift: d.data().shift ?? "FULL", pending: d.data().status === "PENDING" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ success: true, employees, days });
}
