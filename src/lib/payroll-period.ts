import { adminDb } from "@/config/firebase-admin";
import type { Attendance } from "@/lib/attendance";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { type DayMark, quincenaDates, quincenaPay, effectiveSalary, type PayShift, otherShiftDayValue } from "@/utils/payroll";

// A quincena of one store, worked out from attendance and events with the rules of utils/payroll.ts. Closing saves the result as it was,
// so a later change of salary never alters a closed quincena.
export type Line = {
  id: string;
  name: string;
  shift: string;
  salary: number;
  base: number;
  dayValue: number;
  absentDays: number;
  extraDays: number;
  bonuses: number;
  deductions: number;
  net: number;
  /** Days to mark before closing (days before they were hired do not count). */
  unmarked: string[];
  absences: { date: string; paid: boolean; justified: boolean; note?: string }[];
  extras: string[];
  /** Days worked in another shift than their usual, with what each one paid (their own salary for that shift, or its base, over 30). */
  partials?: { date: string; shift: string; value: number }[];
  events: { id?: string; date: string; time?: string; type: string; amount: number; note: string; reviewed_at?: string }[];
  /** Past days where they came and nobody registered their exit (the money was never counted): fixed from the day's window before closing. */
  open?: string[];
  /** What happened each day of the quincena, for the notebook view: P worked, S worked another shift, A absent, J absent with justification, R rest, W worked its rest day. Missing = nobody marked it. */
  marks?: Record<string, string>;
  /** First and last day they count in this quincena (hired / let go), so days outside are not shown as unmarked. */
  start?: string;
  end?: string | null;
  /** Let go: already paid the day they left, so the admin sees the days but does not pay them again. */
  left?: boolean;
  /** Hired inside this quincena (after its first day): the days before are outside their contract. */
  joined?: boolean;
};

export const periodId = (branch: BusinessBranch, year: number, month: number, half: 1 | 2) => `${branch}_${year}-${String(month).padStart(2, "0")}-${half}`;

export async function computeQuincena(branch: BusinessBranch, year: number, month: number, half: 1 | 2) {
  const db = adminDb!;
  const dates = quincenaDates(year, month, half);
  const [from, to] = [dates[0], dates[dates.length - 1]];
  const [people, marks, events] = await Promise.all([
    db.collection("employees").where("branch", "==", branch).where("is_deleted", "==", false).get(),
    // Only by date: a date range plus the store would need a composite index; a quincena is a few hundred small documents.
    db.collection("attendance").where("date", ">=", from).where("date", "<=", to).get(),
    db.collection("payroll_events").where("date", ">=", from).where("date", "<=", to).get(),
  ]);
  const days = marks.docs.map((d) => d.data() as Attendance).filter((d) => d.branch === branch);
  const evs = events.docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string; employee_id: string; branch: string; date: string; time?: string; type: string; amount: number; note: string; reviewed_at?: string }).filter((x) => x.branch === branch);
  const lines: Line[] = [];
  const noSalary: string[] = [];

  for (const doc of people.docs) {
    const e = doc.data();
    // Someone let go inside (or after) this quincena shows the days they worked up to their last day, but they were paid in full the day they left
    // (owner decision 2026-12-22): `left` lines are marked and never counted in the total to pay.
    const ended = e.status === "TERMINATED" && e.terminated_at?.toDate ? caracasDay(e.terminated_at.toDate()) : undefined;
    if (e.in_payroll === false) continue;
    if (e.status !== "ACTIVE" && !(ended && ended >= from)) continue;
    const name = `${e.name ?? ""} ${e.last_name ?? ""}`.trim();
    const salary = effectiveSalary(e.salary, (e.shift ?? "FULL") as PayShift);
    if (!salary) {
      noSalary.push(name);
      continue;
    }
    const mine = days.filter((d) => d.employee_id === doc.id);
    const usual = (e.shift ?? "FULL") as PayShift;
    const marksOf: DayMark[] = mine.map((d) => ({ date: d.date, status: d.status, paid: d.status === "ABSENT" && !!d.justified && !!d.paid, shift: d.worked_shift }));
    const hired = e.hired_at?.toDate ? caracasDay(e.hired_at.toDate()) : from;
    const mineEvents = evs.filter((x) => x.employee_id === doc.id);
    const sum = (type: string) => mineEvents.filter((x) => x.type === type).reduce((s, x) => s + (x.amount || 0), 0);
    const pay = quincenaPay(salary, dates, marksOf, sum("BONUS"), sum("DEDUCTION"), hired, ended, usual, e.shift_salaries);
    lines.push({
      id: doc.id,
      name,
      shift: String(e.shift ?? "FULL"),
      salary,
      base: pay.base,
      dayValue: pay.dayValue,
      absentDays: pay.absentDays,
      extraDays: pay.extraDays,
      bonuses: pay.bonuses,
      deductions: pay.deductions,
      net: pay.net,
      unmarked: pay.unmarked.filter((d) => d >= hired && (!ended || d <= ended)),
      absences: mine.filter((d) => d.status === "ABSENT").map((d) => ({ date: d.date, paid: !!d.justified && !!d.paid, justified: !!d.justified, note: d.note || undefined })).sort((a, b) => a.date.localeCompare(b.date)),
      extras: mine.filter((d) => d.status === "WORKED_REST").map((d) => d.date).sort(),
      partials: mine
        .filter((d) => d.worked_shift && d.worked_shift !== usual && dates.includes(d.date) && (d.status === "PRESENT" || d.status === "WORKED_REST"))
        .map((d) => ({ date: d.date, shift: d.worked_shift!, value: Math.round(otherShiftDayValue(d.worked_shift!, e.shift_salaries)) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      open: mine.filter((d) => (d.status === "PRESENT" || d.status === "WORKED_REST") && !d.leave && d.date < caracasDay(new Date())).map((d) => d.date).sort(),
      marks: Object.fromEntries(
        mine.map((d) => [d.date, d.status === "ABSENT" ? (d.justified ? "J" : "A") : d.status === "REST" ? "R" : d.status === "WORKED_REST" ? "W" : d.worked_shift && d.worked_shift !== usual ? "S" : "P"]),
      ),
      start: hired,
      end: ended ?? null,
      left: !!ended,
      joined: hired > from,
      events: mineEvents.map((x) => ({ id: x.id, date: x.date, time: x.time, type: x.type, amount: x.amount || 0, note: x.note, reviewed_at: x.reviewed_at })).sort((a, b) => a.date.localeCompare(b.date)),
    });
  }
  lines.sort((a, b) => a.name.localeCompare(b.name));
  return { dates, lines, noSalary };
}
