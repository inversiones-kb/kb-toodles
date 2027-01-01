// Payroll rules (owner, 2026-12-12). Pure functions: the screens and the quincena close use only these.

export type PayShift = "MORNING" | "AFTERNOON" | "FULL";

/** What a shift pays per month when nothing else was agreed. A person's own `salary` overrides it (experience, role...). */
export const SHIFT_BASE_SALARY: Record<PayShift, number> = { MORNING: 600_000, AFTERNOON: 700_000, FULL: 1_400_000 };
/** The monthly salary the payroll uses: the person's own agreed amount if there is one, otherwise the base of their shift. */
export const effectiveSalary = (own: number | null | undefined, shift: PayShift) => (Number(own) > 0 ? Number(own) : SHIFT_BASE_SALARY[shift] ?? 0);
/** When each shift starts (Caracas time). The end of a shift is the store's closing, not their exit. */
export const SHIFT_START: Record<PayShift, string> = { MORNING: "07:20", AFTERNOON: "13:50", FULL: "07:20" };
/** The hours of each shift as people say them (the owner's schedule), for screens. */
export const SHIFT_HOURS: Record<PayShift, string> = { MORNING: "7:20 am – 2:00 pm", AFTERNOON: "1:50 pm – 9:00 pm", FULL: "7:20 am – 9:00 pm" };
/** From when lateness is counted (owner decision 2026-12-17): the morning starts at 7:20 but the minutes only count from 7:35. */
export const LATE_FROM: Record<PayShift, string> = { MORNING: "07:35", AFTERNOON: "13:50", FULL: "07:35" };
/** Early exits tolerate this many minutes before they are odd (and the afternoon shift tolerates it for arrivals too). */
export const LATE_TOLERANCE_MIN = 30;
/** Minutes counted from `LATE_FROM` before an arrival is "late" (alert, required note): 7:50 for the morning, 14:20 for the afternoon (owner decision 2026-12-17). */
export const LATE_ALERT_MIN: Record<PayShift, number> = { MORNING: 15, AFTERNOON: 30, FULL: 15 };
/** Is this day's arrival late enough to count (alerts, the notebook's mark)? Measured in the shift it was judged against. */
export const lateAlert = (a: { late_min?: number | null; shift?: string; worked_shift?: string | null }) => (a.late_min ?? 0) > (LATE_ALERT_MIN[(a.worked_shift ?? a.shift) as PayShift] ?? LATE_TOLERANCE_MIN);
/** When each shift ends (HH:mm, Caracas). Leaving more than the tolerance before it is an early exit. */
export const SHIFT_END: Record<PayShift, string> = { MORNING: "14:00", AFTERNOON: "21:00", FULL: "21:00" };

/** One day is worth the monthly salary over 30; a quincena pays 15 of them. */
export const dayValue = (salary: number) => salary / 30;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
/** Minutes since midnight of "HH:mm". */
export const minutesOfDay = (hhmm: string) => minutes(hhmm);
/** An arrival typed this many minutes before "now" needs the store administrator's reason. */
export const BACKDATED_ARRIVAL_MIN = 10;
/** Minutes after the hour lateness starts counting (`LATE_FROM`; 0 if on time or early). */
export const minutesLate = (shift: PayShift, arrival: string) => Math.max(0, minutes(arrival) - minutes(LATE_FROM[shift]));
/**
 * Which shift's start an arrival is measured against. People must arrive at their hour: a shift that starts LATER than their own, chosen by the store
 * administrator, never forgives lateness (a morning person arriving at 12:40 is still 5 h late); only the app admin can. Earlier or equal starts count as chosen.
 */
export const lateRefShift = (usual: PayShift, worked: PayShift | null, byAppAdmin: boolean): PayShift =>
  !worked || byAppAdmin || SHIFT_START[worked] <= SHIFT_START[usual] ? (worked ?? usual) : usual;

/**
 * The hours that tell the shifts apart (HH:mm, Caracas): arriving from AFTERNOON_FROM is an afternoon arrival, from NO_SHIFT_FROM it fits no shift;
 * leaving by MORNING_EXIT_UNTIL is a morning day, later is a full one. The system decides the shift of a day from them: nobody picks it.
 */
export const AFTERNOON_FROM = "12:30";
export const NO_SHIFT_FROM = "16:00";
export const MORNING_EXIT_UNTIL = "16:00";

/**
 * Who can be sent to lunch: a full-time person, a morning person who stays on (owner decision 2026-12-18: a morning cashier may work full days), and an
 * afternoon person who arrived in the morning to work the full day (owner decision 2026-12-19).
 * The shift of the day is still decided at the exit from the hours (`shiftOnExit`): leaving after MORNING_EXIT_UNTIL makes it a full day, which pays
 * the person's own full-shift salary over 30 (or the base) while their morning days keep paying the morning day; their usual shift is never edited.
 */
export const mayLunch = (shift: PayShift, arrival?: string | null) => shift !== "AFTERNOON" || (!!arrival && minutes(arrival) < minutes(AFTERNOON_FROM));

/** Minutes before the shift's end that someone leaves (0 if at or after it). */
export const minutesEarly = (shift: PayShift, exit: string) => Math.max(0, minutes(SHIFT_END[shift]) - minutes(exit));

/**
 * The shift an arrival belongs to. Only a full-time person arriving in the afternoon window enters as afternoon; a morning person arriving that late is
 * simply very late (never re-labelled); from NO_SHIFT_FROM it fits no shift and counts as late for their own.
 */
export function shiftOnArrival(usual: PayShift, arrival: string): { shift: PayShift; outside: boolean } {
  const m = minutes(arrival);
  if (m >= minutes(NO_SHIFT_FROM)) return { shift: usual, outside: true };
  return { shift: m >= minutes(AFTERNOON_FROM) && usual === "FULL" ? "AFTERNOON" : usual, outside: false };
}

/** What is odd about an arrival and must come with the store administrator's note: another shift than theirs, a time that fits no shift, or lateness. */
export function arrivalAnomaly(usual: PayShift, arrival: string): { worked: PayShift; late: number; kind: "outside" | "shift" | "late" | null } {
  const { shift, outside } = shiftOnArrival(usual, arrival);
  const late = minutesLate(shift, arrival);
  return { worked: shift, late, kind: outside ? "outside" : shift !== usual ? "shift" : late > LATE_ALERT_MIN[shift] ? "late" : null };
}

/** The shift of the whole day, decided when they leave: an afternoon arrival is an afternoon day; a morning arrival is a morning day if they leave by MORNING_EXIT_UNTIL, else a full one. */
export function shiftOnExit(usual: PayShift, arrival: string, exit: string): PayShift {
  const m = minutes(arrival);
  if (m >= minutes(NO_SHIFT_FROM)) return usual;
  if (m >= minutes(AFTERNOON_FROM)) return usual === "MORNING" ? usual : "AFTERNOON";
  return minutes(exit) <= minutes(MORNING_EXIT_UNTIL) ? "MORNING" : "FULL";
}
/**
 * The shift of a day still running (no exit yet), seen from `now` (HH:mm): used to prepare the payments of the last day (owner decision 2026-12-31).
 * An afternoon arrival is an afternoon day; a morning arrival is a morning day for someone whose shift is the morning (a missing exit is not proof they stayed:
 * the exit is simply not registered yet, so a morning person is never turned into a full day by the clock), and anyone else who is in the store from the morning
 * (full-time, or an afternoon person who came early) is working the full day.
 */
export function shiftWhileHere(usual: PayShift, arrival: string): PayShift {
  const m = minutes(arrival);
  if (m >= minutes(NO_SHIFT_FROM)) return usual;
  if (m >= minutes(AFTERNOON_FROM)) return usual === "MORNING" ? usual : "AFTERNOON";
  return usual === "MORNING" ? "MORNING" : "FULL";
}
/** 411 -> "6 h 51 min", 45 -> "45 min", 120 -> "2 h". */
export const hoursMinutes = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
};
/** Counts as late only past the tolerance. */
export const isLate = (shift: PayShift, arrival: string, tolerance = LATE_ALERT_MIN[shift]) => minutesLate(shift, arrival) > tolerance;

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** A day as the payroll screens show it: "mar 16 dic" (with the year when asked: "mar 16 dic 2026"). One place, so every screen reads alike. */
export const dayLabel = (date: string, withYear = false) => {
  const [y, m, d] = date.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS[m - 1]}${withYear ? " " + y : ""}`;
};

/** The payroll starts being used here (owner decision 2026-12-15): earlier quincenas have no data in the system, they are neither shown nor closable. */
export const FIRST_QUINCENA = { year: 2026, month: 12, half: 2 as 1 | 2 };
/** Position of a quincena on a line of half-months, to compare and to step. */
export const quincenaIndex = (year: number, month: number, half: 1 | 2) => year * 24 + (month - 1) * 2 + (half - 1);
export const hasData = (year: number, month: number, half: 1 | 2) => quincenaIndex(year, month, half) >= quincenaIndex(FIRST_QUINCENA.year, FIRST_QUINCENA.month, FIRST_QUINCENA.half);

/** The dates (YYYY-MM-DD) of a quincena: first = days 1-15, second = 16 to the end of the month. */
export function quincenaDates(year: number, month: number, half: 1 | 2): string[] {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const [from, to] = half === 1 ? [1, 15] : [16, last];
  return Array.from({ length: to - from + 1 }, (_, i) => `${year}-${String(month).padStart(2, "0")}-${String(from + i).padStart(2, "0")}`);
}

/**
 * PRESENT: worked. REST: weekly rest day (only the full shift has one; it is paid). ABSENT: did not come; it takes a day off the pay
 * unless the admin justified it as paid (`paid`). WORKED_REST: worked its rest day in a busy season: paid one extra day.
 */
export type DayMark = { date: string; status: "PRESENT" | "REST" | "ABSENT" | "WORKED_REST"; paid?: boolean; /** Shift worked that day when it is not their usual one (exceptional weeks). */ shift?: PayShift };

/** Days a quincena pays: 15, or fewer for someone who started inside it (from their first day) or left inside it (up to and including their last day). */
export const paidDays = (dates: string[], startedOn?: string, endedOn?: string) =>
  (startedOn && startedOn > dates[0]) || (endedOn && endedOn < dates[dates.length - 1]) ? Math.min(15, dates.filter((d) => (!startedOn || d >= startedOn) && (!endedOn || d <= endedOn)).length) : 15;

/** Own monthly salary of a person for the shifts other than their usual one (e.g. 700.000 when they work only mornings); empty or 0 = the base of that shift. */
export type ShiftSalaries = Partial<Record<PayShift, number>>;

/** The pay of a day worked in a shift that is not the person's usual one: their own salary for THAT shift when they have one, else the base of that shift, over 30. */
export const otherShiftDayValue = (shift: PayShift, own?: ShiftSalaries) => dayValue(Number(own?.[shift]) || SHIFT_BASE_SALARY[shift]);

export function quincenaPay(salary: number, dates: string[], marks: DayMark[], bonuses = 0, deductions = 0, startedOn?: string, endedOn?: string, usual?: PayShift, own?: ShiftSalaries) {
  const day = dayValue(salary);
  // Days worked in another shift than their usual: they pay the base of that shift, not the usual day. Days they did not come stay absences.
  const partial = marks.filter((m) => dates.includes(m.date) && (m.status === "PRESENT" || m.status === "WORKED_REST") && m.shift && usual && m.shift !== usual);
  const partialAdjust = partial.reduce((t, m) => t + otherShiftDayValue(m.shift!, own) - day, 0);
  const byDate = new Map(marks.map((m) => [m.date, m]));
  const absent = marks.filter((m) => dates.includes(m.date) && m.status === "ABSENT" && !m.paid).length;
  const extra = marks.filter((m) => dates.includes(m.date) && m.status === "WORKED_REST").length;
  const base = day * paidDays(dates, startedOn, endedOn);
  const net = Math.round(base - absent * day + extra * day + partialAdjust + bonuses - deductions);
  return { base: Math.round(base), dayValue: Math.round(day), absentDays: absent, extraDays: extra, partialDays: partial.length, partialAdjust: Math.round(partialAdjust), bonuses, deductions, net, unmarked: dates.filter((d) => !byDate.has(d)) };
}

/** The clock time (HH:mm) in Caracas, where the stores are. */
export const caracasTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Caracas", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

/** "19:05" as people say it in Colombia: "7:05 pm". */
export const to12h = (hhmm?: string | null) => {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** Their own money for the day: what they came with, minus what they spent, is what they must leave with. */
export function cashDiff(cashIn: number, expenses: number[], cashOut: number) {
  const expected = cashIn - expenses.reduce((s, e) => s + e, 0);
  return { expected, diff: cashOut - expected };
}

export type CashMove = { amount: number; at: string };
export type CashBreak = { out_at: string; out_cash?: number; back_at?: string; back_cash?: number };

/**
 * Their own money across the whole day (owner decision 2026-12-17). It starts with what they came with; money that comes in adds, expenses subtract.
 * When the administrator counts them going to lunch, that count settles the morning (its difference is kept) and the account is left in peace: the
 * afternoon starts from what they bring back if she records it ("back_cash": they may have left money at home and return with another amount), otherwise
 * from the count they left with. Nothing counted at lunch: the morning just flows on. At the exit the last part is measured against her count.
 * `expected` is what they should have right now; `parts` are the differences of the counted parts (morning, then afternoon) and `diff` their sum (null
 * while nothing was counted). Each part is its own account (owner decision 2026-12-17): a shortage of one never cancels a surplus of the other, see `cashOff`.
 */
export function cashDay(a: { cash_in?: number; expenses?: CashMove[]; income?: CashMove[]; breaks?: CashBreak[]; cash_out?: number | null }) {
  const net = (from: number, to: number) => {
    const inside = (m: CashMove) => {
      const t = Date.parse(m.at);
      return t >= from && t < to;
    };
    const sum = (l?: CashMove[]) => (l ?? []).filter(inside).reduce((s, m) => s + m.amount, 0);
    return sum(a.income) - sum(a.expenses);
  };
  let start = a.cash_in ?? 0;
  let since = -Infinity;
  const parts: number[] = [];
  for (const b of a.breaks ?? []) {
    const out = Date.parse(b.out_at);
    const expected = start + net(since, out);
    if (b.out_cash != null) {
      parts.push(b.out_cash - expected);
      start = b.out_cash;
    } else start = expected;
    if (b.back_cash != null) {
      start = b.back_cash;
      since = b.back_at ? Date.parse(b.back_at) : out;
    } else since = out;
  }
  const expected = start + net(since, Infinity);
  if (a.cash_out != null) parts.push(a.cash_out - expected);
  return { expected, diff: parts.length ? parts.reduce((s, x) => s + x, 0) : null, parts };
}

type CashFields = { cash_diff?: number | null; cash_parts?: number[] | null };
/** Does any counted part of the day not match? (The sum alone could hide a shortage behind a surplus.) */
export const cashOff = (a: CashFields) => !!a.cash_parts?.some((x) => x !== 0) || (a.cash_diff ?? 0) !== 0;
/** The difference in words: "le faltan $6.000", or with two counted parts "Mañana: faltan $6.000 · Tarde: sobran $6.000". */
export function cashDiffWords(a: CashFields, fmt: (n: number) => string) {
  const word = (x: number, plural: boolean) => (x === 0 ? "cuadra" : `${plural ? (x > 0 ? "sobran" : "faltan") : x > 0 ? "le sobran" : "le faltan"} ${fmt(Math.abs(x))}`);
  const parts = a.cash_parts ?? [];
  if (parts.length > 1) return parts.map((x, i) => `${i === 0 ? "Mañana" : "Tarde"}: ${word(x, true)}`).join(" · ");
  return word(parts.length === 1 ? parts[0] : (a.cash_diff ?? 0), false);
}
