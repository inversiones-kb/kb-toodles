import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { type Attendance, attendanceRef, onLunch, readAttendance, settleRequest } from "@/lib/attendance";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { caracasDay } from "@/utils/checkout.utils";
import { arrivalAnomaly, mayLunch, BACKDATED_ARRIVAL_MIN, caracasTime, cashDay, LATE_TOLERANCE_MIN, lateRefShift, minutesEarly, minutesLate, shiftOnExit, type PayShift } from "@/utils/payroll";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { SHIFTS } from "@/types/employee.types";
import { FieldValue } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// GET ?branch=&date= — the store's people for one day, with what the attendance post recorded and what the admin has marked.
export async function GET(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const url = new URL(request.url);
  const branch = z.enum(BUSINESS_BRANCHES).safeParse(url.searchParams.get("branch"));
  const day = date.safeParse(url.searchParams.get("date"));
  if (!branch.success || !day.success) return fail("Datos inválidos", 400);
  if (!mayUseBranch(staff, branch.data)) return fail("No autorizado", 403);

  const [people, marks, eventDocs, userDocs] = await Promise.all([
    adminDb.collection("employees").where("branch", "==", branch.data).where("is_deleted", "==", false).get(),
    adminDb.collection("attendance").where("branch", "==", branch.data).where("date", "==", day.data).get(),
    adminDb.collection("payroll_events").where("branch", "==", branch.data).where("date", "==", day.data).get(),
    adminDb.collection("users").where("branch", "==", branch.data).get(),
  ]);
  const withUser = new Set(userDocs.docs.filter((u) => !u.data().is_deleted && u.data().employee_id).map((u) => u.data().employee_id as string));
  const events = eventDocs.docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string; employee_id: string; type: string; amount: number; note: string });
  const byEmployee = new Map(marks.docs.map((d) => [d.data().employee_id as string, d.data() as Attendance]));
  const employees = people.docs
    .filter((d) => !["TERMINATED", "SUSPENDED"].includes(d.data().status))
    .map((d) => ({
      id: d.id,
      name: `${d.data().name ?? ""} ${d.data().last_name ?? ""}`.trim(),
      shift: d.data().shift ?? "FULL",
      pending: d.data().status === "PENDING",
      has_user: withUser.has(d.id),
      in_payroll: d.data().in_payroll !== false,
      day: byEmployee.get(d.id) ?? null,
      events: events.filter((e) => e.employee_id === d.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ success: true, employees });
}

const review = z.object({ employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/), date, cash_reviewed: z.boolean().optional(), approve_cash: z.number().min(0).max(1e9).optional(), end_cash: z.number().min(0).max(1e9).nullable().optional(), lunch_cash: z.number().min(0).max(1e9).nullable().optional(), back_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), out_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), exit_note: z.string().trim().max(300).optional() }).refine((r) => r.cash_reviewed !== undefined || r.approve_cash !== undefined || r.end_cash !== undefined || r.lunch_cash !== undefined);
const body = z.object({
  employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/),
  branch: z.enum(BUSINESS_BRANCHES),
  date,
  status: z.enum(["PRESENT", "ABSENT", "REST", "WORKED_REST"]),
  justified: z.boolean().optional(),
  paid: z.boolean().optional(),
  note: z.string().max(300).optional(),
});

// PUT — the admin marks the day (present, absent, rest...). Keeps what the attendance post recorded. An absence is unjustified, and
// takes the day off the pay, unless she justifies it and decides whether that day is still paid.
export async function PUT(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const raw = await request.json().catch(() => null);
  // Interim mode: the store administrator records the day (arrival, money, expenses, exits); the app admin also justifies absences and marks rest days.
  const isAdmin = staff.role === "ADMIN" || staff.extra.includes("ADMIN");
  // The store administrator records only today; earlier days are read-only for her.
  const when = (raw as { date?: unknown } | null)?.date;
  // The one exception: closing a shift nobody closed (the exit of a person who came and was never registered leaving), up to a week back.
  const closesOldShift = typeof when === "string" && (raw as { end_cash?: unknown }).end_cash !== undefined && when >= caracasDay(new Date(Date.now() - 7 * 864e5));
  if (!isAdmin && typeof when === "string" && when !== caracasDay(new Date()) && !closesOldShift) return fail("Solo puedes registrar el día de hoy.", 403);
  const corrected = correction.safeParse(raw);
  if (corrected.success) return correct(staff, corrected.data);
  const expenseChange = expenseOp.safeParse(raw);
  if (expenseChange.success && !("status" in (raw ?? {}))) return changeExpenses(staff, expenseChange.data, isAdmin);
  const shiftOfDay = workedShiftBody.safeParse(raw);
  if (shiftOfDay.success) return isAdmin ? setWorkedShift(staff, shiftOfDay.data, isAdmin) : fail("El turno del día lo decide el sistema por las horas; solo el administrador de la app puede cambiarlo.", 403);
  const reviewed = review.safeParse(raw);
  if (reviewed.success && !("status" in (raw ?? {}))) {
    const mine = (await attendanceRef(reviewed.data.employee_id, reviewed.data.date).get()).data();
    if (!mine || !mayUseBranch(staff, mine.branch)) return fail("No autorizado", 403);
    // The administrator counted the money of someone who asked to leave / go to lunch / come back: approve it with her count.
    // The administrator sends someone to lunch or welcomes them back: she counted their money, it is recorded with her figure.
    if (reviewed.data.lunch_cash !== undefined) {
      const back = onLunch(mine as Attendance);
      if (!mine.in_at || mine.leave || !mayLunch((mine.worked_shift ?? mine.shift) as PayShift, mine.arrival) || (!back && (mine.breaks ?? []).length)) return fail("Esa persona no puede salir a almorzar ahora.", 409);
      // She may say the hour they really left or returned (she forgot to register it): never in the future, never before they left / arrived.
      let at = new Date();
      const hm = back ? reviewed.data.back_at : reviewed.data.out_at;
      if (hm) {
        at = new Date(`${reviewed.data.date}T${hm}:00-04:00`);
        if (at.getTime() > Date.now()) return fail("Esa hora todavía no ha llegado.", 409);
        if (back && at <= new Date((mine.breaks ?? []).at(-1)?.out_at ?? 0)) return fail("No puede volver antes de haber salido a almorzar.", 409);
        if (!back && mine.arrival && hm <= mine.arrival) return fail("No puede salir a almorzar antes de haber llegado.", 409);
      }
      await attendanceRef(reviewed.data.employee_id, reviewed.data.date).update({ exit_request: { kind: back ? "LUNCH_BACK" : "LUNCH_OUT", at: at.toISOString(), cash: reviewed.data.lunch_cash } });
      await settleRequest(reviewed.data.employee_id, reviewed.data.date, reviewed.data.lunch_cash, staff.uid);
      return NextResponse.json({ success: true });
    }
    // The administrator ends someone's shift: she counted their money, the exit is now and closes with her count.
    if (reviewed.data.end_cash !== undefined) {
      if (!mine.in_at || mine.leave || mine.exit_request || onLunch(mine as Attendance)) return fail("Esa persona no está en turno.", 409);
      const ref = attendanceRef(reviewed.data.employee_id, reviewed.data.date);
      // The system decides the shift of the day from the arrival and exit hours (nobody picks it); anything odd needs the store administrator's note.
      // She may say the hour they really left (they forgot to close the shift): never in the future, never before they arrived; a past day needs it.
      const hm = reviewed.data.out_at;
      const exitInstant = hm ? new Date(`${reviewed.data.date}T${hm}:00-04:00`) : new Date();
      if (!hm && reviewed.data.date < caracasDay(new Date())) return fail("Escribe a qué hora salió.", 400);
      if (exitInstant.getTime() > Date.now()) return fail("Esa hora todavía no ha llegado.", 409);
      if (hm && mine.arrival && hm <= mine.arrival) return fail("No puede salir antes de haber llegado.", 409);
      const exitAt = caracasTime(exitInstant);
      const ficha = mine.shift as PayShift;
      const current = (mine.worked_shift ?? ficha) as PayShift;
      const final = mine.arrival ? shiftOnExit(ficha, mine.arrival, exitAt) : current;
      const early = minutesEarly(final, exitAt);
      const odd = final !== ficha || early > LATE_TOLERANCE_MIN;
      const note = reviewed.data.exit_note?.trim();
      if (odd && !isAdmin && !note) return fail("Escribe el motivo: la salida tiene algo distinto a lo normal.", 400);
      const patch: Record<string, unknown> = { exit_request: { kind: "END", at: exitInstant.toISOString(), cash: reviewed.data.end_cash } };
      if (odd && note) patch.exit_note = note;
      if (early > LATE_TOLERANCE_MIN) patch.early_exit_min = early;
      if (final !== current) {
        patch.worked_shift = final === ficha ? FieldValue.delete() : final;
        patch.shift_set_by = final === ficha ? FieldValue.delete() : { by: staff.uid, by_name: await nameOfUser(staff.uid), at: new Date().toISOString() };
        if (mine.arrival) patch.late_min = minutesLate(lateRefShift(ficha, final === ficha ? null : final, isAdmin), mine.arrival);
      }
      await ref.update(patch);
      await settleRequest(reviewed.data.employee_id, reviewed.data.date, reviewed.data.end_cash, staff.uid);
      return NextResponse.json({ success: true });
    }
    if (reviewed.data.approve_cash !== undefined) {
      const done = await settleRequest(reviewed.data.employee_id, reviewed.data.date, reviewed.data.approve_cash, staff.uid);
      return done ? NextResponse.json({ success: true }) : fail("Esa persona no tiene un pedido pendiente.", 409);
    }
    await attendanceRef(reviewed.data.employee_id, reviewed.data.date).set({ cash_reviewed: reviewed.data.cash_reviewed }, { merge: true });
    return NextResponse.json({ success: true });
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return fail("Datos inválidos", 400);
  // She can note that someone did not come; justifying it, rest days and extra pay are the app admin's.
  if (!isAdmin && !(parsed.data.status === "ABSENT" && !parsed.data.justified && !parsed.data.paid)) return fail("Solo el administrador de la app marca ese estado del día.", 403);
  const { employee_id, branch, date: day, status, justified, paid, note } = parsed.data;
  if (!mayUseBranch(staff, branch)) return fail("No autorizado", 403);
  const person = (await adminDb.collection("employees").doc(employee_id).get()).data();
  if (!person || person.is_deleted || person.branch !== branch) return fail("Ese empleado ya no existe.", 404);
  const absent = status === "ABSENT";
  await attendanceRef(employee_id, day).set(
    { employee_id, branch, date: day, shift: person.shift ?? "FULL", status, justified: absent ? !!justified : false, paid: absent && justified ? !!paid : false, note: note ?? "", source: "admin" },
    { merge: true },
  );
  return NextResponse.json({ success: true });
}

// The shift someone worked on one day when it is not their usual one (an exceptional week): the store administrator (today only, checked above) or the app admin; it changes the pay (that day
// pays the base of that shift over 30) and the lateness (measured from that shift's start). Their usual shift clears it.
const workedShiftBody = z.object({ employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/), branch: z.enum(BUSINESS_BRANCHES), date, worked_shift: z.enum(SHIFTS).nullable() });

async function setWorkedShift(staff: { uid: string; role: string; extra: string[]; branch: string }, input: z.infer<typeof workedShiftBody>, byAppAdmin: boolean) {
  const { employee_id, branch, date: day, worked_shift } = input;
  if (!mayUseBranch(staff, branch)) return fail("No autorizado", 403);
  const person = (await adminDb!.collection("employees").doc(employee_id).get()).data();
  if (!person || person.is_deleted || person.branch !== branch) return fail("Ese empleado ya no existe.", 404);
  const before = await readAttendance(employee_id, day);
  if (!before?.in_at) return fail("Primero marca su llegada de ese día.", 409);
  const usual = (person.shift ?? "FULL") as PayShift;
  const worked = worked_shift && worked_shift !== usual ? worked_shift : null;
  const patch: Record<string, unknown> = {
    worked_shift: worked ?? FieldValue.delete(),
    // Putting back a day that was paid as another (shorter) shift = the admin pays it in full on purpose: kept so the receipt can say so.
    full_credit: !worked && before.worked_shift && before.worked_shift !== usual ? true : FieldValue.delete(),
    shift_set_by: worked ? { by: staff.uid, by_name: await nameOfUser(staff.uid), at: new Date().toISOString() } : FieldValue.delete(),
    corrections: [...(before.corrections ?? []), { by: staff.uid, at: new Date().toISOString(), was: { worked_shift: before.worked_shift ?? null, late_min: before.late_min ?? null } }],
  };
  // Arrivals must be on time: a later-starting shift chosen by the store administrator does not erase the lateness (see lateRefShift).
  if (before.arrival) patch.late_min = minutesLate(lateRefShift(usual, worked, byAppAdmin), before.arrival);
  await attendanceRef(employee_id, day).update(patch);
  return NextResponse.json({ success: true });
}

// Fixes what the person wrote at the post (arrival, the money in and out, expenses), or records a day they forgot to mark. Only people
// who run the day sheet do it; the employee never edits their own. What was there before stays in `corrections`, with who and when.
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const money = z.number().min(0).max(1e9);
const correction = z.object({
  employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/),
  branch: z.enum(BUSINESS_BRANCHES),
  date,
  correct: z
    .object({
      arrival: hhmm.optional(),
      /** Why the arrival is odd (another shift, late, outside every shift): required of the store administrator, checked below. */
      arrival_note: z.string().trim().max(300).optional(),
      cash_in: money.optional(),
      leave: hhmm.optional(),
      cash_out: money.optional(),
      expenses: z.array(z.object({ amount: money, concept: z.string().trim().max(80) })).max(30).optional(),
    })
    .refine((c) => Object.keys(c).length > 0),
});

// An expense of someone's own money during their shift, written by whoever runs the day sheet the moment it happens (replaces the paper notebook):
// the amount leaves what they "should have", and at the exit her count is measured against that. Removing one keeps the old list in `corrections`.
const expenseOp = z
  .object({
    employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/),
    date,
    add_expense: z.object({ amount: z.number().int().min(1).max(1e9), concept: z.string().trim().max(80) }).optional(),
    remove_expense: z.string().min(1).max(40).optional(),
    // Money that came in during the day (owner decision 2026-12-17): it adds to what they should have, like an expense subtracts.
    add_income: z.object({ amount: z.number().int().min(1).max(1e9), concept: z.string().trim().max(80) }).optional(),
    remove_income: z.string().min(1).max(40).optional(),
  })
  .refine((o) => [o.add_expense, o.remove_expense, o.add_income, o.remove_income].filter((v) => v !== undefined).length === 1);

async function changeExpenses(staff: { uid: string; role: string; extra: string[]; branch: string }, input: z.infer<typeof expenseOp>, isAdmin: boolean) {
  const ref = attendanceRef(input.employee_id, input.date);
  const a = (await ref.get()).data() as Attendance | undefined;
  if (!a || !mayUseBranch(staff, a.branch)) return fail("No autorizado", 403);
  if (!a.in_at) return fail("Primero marca su llegada de ese día.", 409);
  if (a.leave && !isAdmin) return fail("Esa persona ya salió: sus gastos ya no se cambian aquí.", 409);
  const field = input.add_income || input.remove_income ? "income" : "expenses";
  const before = a[field] ?? [];
  const now = new Date().toISOString();
  const added = input.add_expense ?? input.add_income;
  const gone = input.remove_expense ?? input.remove_income;
  const next = added ? [...before, { amount: added.amount, concept: added.concept, at: now }] : before.filter((e) => e.at !== gone);
  if (next.length === before.length) return fail(field === "income" ? "Ese ingreso ya no está." : "Ese gasto ya no está.", 404);
  const patch: Record<string, unknown> = { [field]: next };
  const day = cashDay({ ...a, [field]: next });
  if (day.diff !== null) Object.assign(patch, { cash_diff: day.diff, cash_parts: day.parts });
  if (gone) patch.corrections = [...(a.corrections ?? []), { by: staff.uid, at: now, was: { [field]: before } }];
  await ref.update(patch);
  return NextResponse.json({ success: true });
}

const nameOfUser = async (uid: string) => {
  const u = (await adminDb!.collection("users").doc(uid).get()).data();
  return [u?.name, u?.last_name].filter(Boolean).join(" ") || "Administración";
};

async function correct(staff: { uid: string; role: string; extra: string[]; branch: string }, input: z.infer<typeof correction>) {
  const { employee_id, branch, date: day, correct: c } = input;
  if (!mayUseBranch(staff, branch)) return fail("No autorizado", 403);
  const person = (await adminDb!.collection("employees").doc(employee_id).get()).data();
  if (!person || person.is_deleted || person.branch !== branch) return fail("Ese empleado ya no existe.", 404);
  const shift = (person.shift ?? "FULL") as PayShift;
  const before = await readAttendance(employee_id, day);
  const next: Attendance = before ?? { employee_id, branch, date: day, shift, status: "PRESENT", justified: false, paid: false, source: "admin" };
  if (!before?.in_at && (c.arrival === undefined || c.cash_in === undefined)) return fail("Para registrar su llegada pon la hora y el dinero con que llegó.", 400);
  // Caracas is UTC-4 all year: a time typed there becomes the instant stored.
  const instant = (t: string) => new Date(`${day}T${t}:00-04:00`).toISOString();
  // The system decides the shift of an arrival from its hour (nobody picks it) and measures lateness from it; anything odd in a FIRST arrival needs the store administrator's note.
  const first = !before?.in_at;
  const anomaly = c.arrival !== undefined ? arrivalAnomaly(shift, c.arrival) : null;
  const byAppAdmin = staff.role === "ADMIN" || staff.extra.includes("ADMIN");
  const arrivalNote = c.arrival_note?.trim();
  if (first && anomaly?.kind && !byAppAdmin && !arrivalNote) return fail("Escribe el motivo: la llegada tiene algo distinto a lo normal.", 400);
  // The hour of today's arrival may be typed (people arrive before she can write it down), but never in the future, and an hour well before now
  // needs her reason; the moment she wrote it down is kept next to it (owner decision 2026-12-17).
  let backdated = false;
  if (first && c.arrival !== undefined && day === caracasDay(new Date())) {
    const typed = Date.parse(instant(c.arrival));
    if (typed > Date.now() + 3 * 60e3 && !byAppAdmin) return fail("La hora de llegada no puede ser futura.", 400);
    backdated = Date.now() - typed > BACKDATED_ARRIVAL_MIN * 60e3;
    if (backdated && !byAppAdmin && !arrivalNote) return fail("Escribe el motivo: la hora de llegada es anterior a la de ahora.", 400);
    next.arrival_logged_at = new Date().toISOString();
  }
  if (c.arrival !== undefined)
    Object.assign(next, {
      arrival: c.arrival,
      late_min: first ? anomaly!.late : minutesLate((before?.worked_shift ?? shift) as PayShift, c.arrival),
      in_at: instant(c.arrival),
      status: before?.status === "WORKED_REST" ? "WORKED_REST" : "PRESENT",
    });
  if (first && anomaly) {
    if (anomaly.worked !== shift) Object.assign(next, { worked_shift: anomaly.worked, shift_set_by: { by: staff.uid, by_name: await nameOfUser(staff.uid), at: new Date().toISOString() } });
    if ((anomaly.kind || backdated) && arrivalNote) next.arrival_note = arrivalNote;
  } else if (first && backdated && arrivalNote) next.arrival_note = arrivalNote;
  if (c.cash_in !== undefined) next.cash_in = c.cash_in;
  if (c.expenses) next.expenses = c.expenses.map((e, i) => ({ ...e, at: before?.expenses?.[i]?.at ?? new Date().toISOString() }));
  if (c.leave !== undefined) Object.assign(next, { leave: c.leave, out_at: instant(c.leave) });
  if (c.cash_out !== undefined) next.cash_out = c.cash_out;
  // Fixing the exit (or arrival) of a day that already has both re-judges the shift paid that day from the new hours, as the exit does; otherwise a late exit
  // keeps paying a full day after it is corrected to 14:00 (found 2026-12-29: Mariangel, Rommey, Yenderlin).
  if (!first && (c.leave !== undefined || c.arrival !== undefined) && next.arrival && next.leave) {
    const final = shiftOnExit(shift, next.arrival, next.leave);
    if (final !== ((before?.worked_shift ?? shift) as PayShift)) {
      const mark = final === shift ? { worked_shift: FieldValue.delete(), shift_set_by: FieldValue.delete() } : { worked_shift: final, shift_set_by: { by: staff.uid, by_name: await nameOfUser(staff.uid), at: new Date().toISOString() } };
      Object.assign(next, mark, { late_min: minutesLate(lateRefShift(shift, final === shift ? null : final, byAppAdmin), next.arrival) });
    }
  }
  const measured = cashDay(next);
  if (measured.diff !== null) Object.assign(next, { cash_diff: measured.diff, cash_parts: measured.parts });
  const keys = ["arrival", "cash_in", "expenses", "leave", "cash_out", "status"] as const;
  const was = Object.fromEntries(keys.map((k) => [k, before?.[k] ?? null]));
  const log = [...(before?.corrections ?? []), { by: staff.uid, at: new Date().toISOString(), was }];
  await attendanceRef(employee_id, day).set({ ...next, corrections: log }, { merge: true });
  return NextResponse.json({ success: true });
}
