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
export const LATE_TOLERANCE_MIN = 30;

/**
 * Interim mode (owner decision 2026-12-13): the store administrator takes attendance herself (arrivals, money, expenses, lunch, exits) from the day
 * sheet; employees have no self-service post until the control station (tablet + fingerprint reader) exists. Flip to true to bring the post back.
 */
export const EMPLOYEE_SELF_SERVICE = false;

/** One day is worth the monthly salary over 30; a quincena pays 15 of them. */
export const dayValue = (salary: number) => salary / 30;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
/** Minutes after the shift's start (0 if on time or early). */
export const minutesLate = (shift: PayShift, arrival: string) => Math.max(0, minutes(arrival) - minutes(SHIFT_START[shift]));
/** 411 -> "6 h 51 min", 45 -> "45 min", 120 -> "2 h". */
export const hoursMinutes = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
};
/** Counts as late only past the tolerance. */
export const isLate = (shift: PayShift, arrival: string, tolerance = LATE_TOLERANCE_MIN) => minutesLate(shift, arrival) > tolerance;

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
export type DayMark = { date: string; status: "PRESENT" | "REST" | "ABSENT" | "WORKED_REST"; paid?: boolean };

/** Days a quincena pays: 15, or fewer for someone who started inside it (from their first day) or left inside it (up to and including their last day). */
export const paidDays = (dates: string[], startedOn?: string, endedOn?: string) =>
  (startedOn && startedOn > dates[0]) || (endedOn && endedOn < dates[dates.length - 1]) ? Math.min(15, dates.filter((d) => (!startedOn || d >= startedOn) && (!endedOn || d <= endedOn)).length) : 15;

export function quincenaPay(salary: number, dates: string[], marks: DayMark[], bonuses = 0, deductions = 0, startedOn?: string, endedOn?: string) {
  const day = dayValue(salary);
  const byDate = new Map(marks.map((m) => [m.date, m]));
  const absent = marks.filter((m) => dates.includes(m.date) && m.status === "ABSENT" && !m.paid).length;
  const extra = marks.filter((m) => dates.includes(m.date) && m.status === "WORKED_REST").length;
  const base = day * paidDays(dates, startedOn, endedOn);
  const net = Math.round(base - absent * day + extra * day + bonuses - deductions);
  return { base: Math.round(base), dayValue: Math.round(day), absentDays: absent, extraDays: extra, bonuses, deductions, net, unmarked: dates.filter((d) => !byDate.has(d)) };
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
