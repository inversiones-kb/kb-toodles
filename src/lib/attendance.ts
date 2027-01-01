import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { caracasTime, cashDay } from "@/utils/payroll";

// One document per employee per day (`{employeeId}_{YYYY-MM-DD}`): what the attendance post recorded (arrival, their own money, expenses,
// exit) and what the admin decided for the day (absence, rest). Server only.
export type ExitRequest = { kind: "END" | "LUNCH_OUT" | "LUNCH_BACK"; at: string; cash: number | null };
export type Expense = { amount: number; concept: string; at: string };
export type Attendance = {
  employee_id: string;
  branch: BusinessBranch;
  date: string;
  shift: string;
  /** PRESENT: worked. ABSENT: did not come. REST: weekly rest day. WORKED_REST: worked its rest day in a busy season (one extra day). */
  status: "PRESENT" | "ABSENT" | "REST" | "WORKED_REST";
  /** Absence only: justified by the admin, and whether that day is still paid. Unjustified absences take the day off the pay. */
  justified?: boolean;
  paid?: boolean;
  note?: string;
  arrival?: string;
  late_min?: number;
  /** Shift worked that day when it is not the person's usual one (an exceptional week); the pay and the lateness use it. Absent = their usual shift. */
  worked_shift?: "MORNING" | "AFTERNOON" | "FULL";
  /** The admin paid this day in full on purpose although they left early / did another shift. */
  full_credit?: boolean;
  /** Why the arrival was odd (another shift, late, outside every shift): written by the store administrator, required. */
  arrival_note?: string;
  /** Who set the shift of this day (when it is not their own) and when: the store administrator or the app admin. No approval needed, the record is the control. */
  shift_set_by?: { by: string; by_name: string; at: string } | null;
  /** Left before the end of the shift: how many minutes early, and why (the store administrator writes it, it is required). */
  early_exit_min?: number;
  exit_note?: string;
  in_at?: string;
  cash_in?: number;
  expenses?: Expense[];
  /** Money that came in during the day (given to them, back from lunch with more...): adds to what they should have. */
  income?: Expense[];
  /** The moment the arrival was written down (the hour typed in `arrival` may be earlier). */
  arrival_logged_at?: string;
  leave?: string;
  out_at?: string;
  cash_out?: number;
  cash_diff?: number;
  /** The difference of each counted part of the day (morning counted at lunch, then the afternoon at the exit); `cash_diff` is their sum. */
  cash_parts?: number[];
  /** The admin looked at a difference in their money. */
  cash_reviewed?: boolean;
  /** The store administrator saw them and confirmed their money before they left. */
  exit_approved?: { by: string; at: string } | null;
  /** Someone asked to leave (end of shift) or to go to lunch / come back; it stays here until the store administrator counts their money and approves. */
  exit_request?: ExitRequest | null;
  /** Lunch breaks (full shift), each with the money verified when going out and when coming back. */
  breaks?: { out_at: string; out_cash?: number; back_at?: string; back_cash?: number; back_logged_at?: string }[];
  /** What the person said they carried when they asked to leave, before the administrator's count (`cash_out` holds the counted one). */
  cash_declared?: number;
  /** How they identified themselves at the post. */
  method_in?: "huella" | "cedula";
  method_out?: "huella" | "cedula";
  source: "kiosk" | "admin";
  /** Fixes made after the fact by whoever runs the day sheet: who, when, and what the fields held before. */
  corrections?: { by: string; at: string; was: Record<string, unknown> }[];
};

export const attendanceRef = (employeeId: string, date: string) => adminDb!.collection("attendance").doc(`${employeeId}_${date}`);
export const readAttendance = async (employeeId: string, date: string) => (await attendanceRef(employeeId, date).get()).data() as Attendance | undefined;

/** On lunch right now: the last break has no return yet. */
export const onLunch = (a?: Pick<Attendance, "breaks"> | null) => !!a?.breaks?.length && !a.breaks[a.breaks.length - 1].back_at;

/**
 * The store administrator counted the money and approves what the person asked for. `counted` is her count; the figure the person gave is
 * kept. An end of shift closes the day (the difference is measured against the count); lunch out/back record the verified money.
 */
export async function settleRequest(employeeId: string, date: string, counted: number | null, by: string): Promise<Attendance | null> {
  const ref = attendanceRef(employeeId, date);
  const a = (await ref.get()).data() as Attendance | undefined;
  const r = a?.exit_request;
  if (!a || !r) return null;
  const patch: Partial<Attendance> = { exit_request: null };
  if (r.kind === "END") {
    // Without a count (interim mode: she verified the money on paper) the exit is just recorded and approved: no new difference is measured.
    const counts = counted === null ? {} : { cash_out: counted };
    Object.assign(patch, { leave: caracasTime(new Date(r.at)), out_at: r.at, cash_declared: r.cash, ...counts, exit_approved: { by, at: new Date().toISOString() } });
  } else if (r.kind === "LUNCH_OUT") {
    patch.breaks = [...(a.breaks ?? []), { out_at: r.at, ...(counted === null ? {} : { out_cash: counted }) }];
  } else {
    const breaks = [...(a.breaks ?? [])];
    if (breaks.length) breaks[breaks.length - 1] = { ...breaks[breaks.length - 1], back_at: r.at, back_logged_at: new Date().toISOString(), ...(counted === null ? {} : { back_cash: counted }) };
    patch.breaks = breaks;
  }
  // The difference of the day: every counted part (lunch and exit) against what they should have had (see `cashDay`).
  const day = cashDay({ ...a, ...patch } as Attendance);
  if (day.diff !== null) Object.assign(patch, { cash_diff: day.diff, cash_parts: day.parts });
  await ref.set(patch, { merge: true });
  return { ...a, ...patch } as Attendance;
}
