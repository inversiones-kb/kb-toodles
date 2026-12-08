import type { DayShiftSummary } from "./today";

export type CashierMismatches = {
  name: string;
  shifts: number;
  /** Shifts with any mismatch. */
  off: number;
  /** Cash short (negative) and over (positive), in pesos. */
  short: number;
  over: number;
  /** Terminal / mobile payment mismatches. */
  bank: number;
};

/** Per cashier, over checked shifts: who was off, the most money short first. */
export function rankMismatches(shifts: DayShiftSummary[]): CashierMismatches[] {
  const people = new Map<string, CashierMismatches>();
  for (const s of shifts) {
    if (s.status !== "CHECKED") continue;
    const name = s.short ?? s.cashier;
    const p = people.get(name) ?? { name, shifts: 0, off: 0, short: 0, over: 0, bank: 0 };
    p.shifts++;
    if (s.balanced === false || s.bank.length) p.off++;
    if (s.balanced === false) {
      if ((s.diff ?? 0) < 0) p.short += s.diff ?? 0;
      else p.over += s.diff ?? 0;
    }
    p.bank += s.bank.length;
    people.set(name, p);
  }
  return [...people.values()]
    .map((p) => ({ ...p, short: Math.round(p.short), over: Math.round(p.over) }))
    .filter((p) => p.off).sort((a, b) => a.short - b.short || b.off - a.off);
}
