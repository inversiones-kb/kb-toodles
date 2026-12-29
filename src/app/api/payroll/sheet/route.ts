import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { type Attendance, onLunch } from "@/lib/attendance";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { lateAlert, cashOff, caracasTime } from "@/utils/payroll";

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

  const [people, marks, fresh] = await Promise.all([
    adminDb.collection("employees").where("branch", "==", branch.data).where("is_deleted", "==", false).get(),
    adminDb.collection("attendance").where("date", ">=", from.data).where("date", "<=", to.data).get(),
    // Fingerprints people registered themselves at the post today: she should know, in case someone took a colleague's ID number.
    adminDb.collection("fingerprints").where("enrolled_at", ">=", new Date(`${caracasDay(new Date())}T00:00:00-04:00`).toISOString()).get(),
  ]);
  const newFinger = new Set(fresh.docs.filter((d) => d.data().enrolled_by === "puesto").map((d) => d.id));
  const days: Record<string, Record<string, { s: Attendance["status"]; in: boolean; on: boolean; late: boolean; j: boolean; rv: boolean; lunch: boolean; ar?: string; ci?: number; ex?: number; en?: number; lo?: string; lk?: string; lv?: string }>> = {};
  for (const d of marks.docs) {
    const a = d.data() as Attendance;
    if (a.branch !== branch.data) continue;
    (days[a.employee_id] ??= {})[a.date] = { s: a.status, in: !!a.in_at, on: !!a.in_at && !a.leave, lunch: onLunch(a), rv: cashOff(a) && !a.cash_reviewed, late: lateAlert(a), j: !!a.justified, ...detail(a) };
  }
  const employees = people.docs
    .filter((d) => !["TERMINATED", "SUSPENDED"].includes(d.data().status) && d.data().in_payroll !== false)
    .map((d) => ({ id: d.id, name: `${d.data().name ?? ""} ${d.data().last_name ?? ""}`.trim(), shift: d.data().shift ?? "FULL", pending: d.data().status === "PENDING", new_finger: newFinger.has(d.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Shifts nobody closed in the last days (they came, no exit was registered): the store administrator must close them the day they happened, whatever quincena that is.
  const today = caracasDay(new Date());
  const recent = await adminDb.collection("attendance").where("date", ">=", caracasDay(new Date(Date.now() - 7 * 864e5))).where("date", "<", today).get();
  const byId = new Map(employees.map((e) => [e.id, e.name]));
  const open = recent.docs
    .map((d) => d.data() as Attendance)
    .filter((a) => a.branch === branch.data && (a.status === "PRESENT" || a.status === "WORKED_REST") && !a.leave && byId.has(a.employee_id))
    .map((a) => ({ id: a.employee_id, name: byId.get(a.employee_id)!, date: a.date, arrival: a.arrival ?? null }))
    .sort((x, y) => x.date.localeCompare(y.date));
  return NextResponse.json({ success: true, employees, days, open });
}
