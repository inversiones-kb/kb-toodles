import { computeBankDiffs } from "@/utils/reconciliation.utils";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

// First sale of the day that no shift of this register can claim: anything after
// the latest closing time (or any sale, if nobody has closed yet). Times are
// HH:MM:SS, store local time.
export function firstUnclaimedSale(sales: string[], closes: string[]): string | null {
  const lastClose = closes.reduce((a, b) => (b > a ? b : a), "");
  return sales.filter((s) => s > lastClose).sort()[0] ?? null;
}

const TIME_ZONE = "America/Caracas";

export const caracasDay = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);

// The ADN pull matches sales by time of day only, so a shift must close on the
// day it opened. A late close is stamped at the end of that day (the window then
// covers the same sales as "last sale" would, without asking ADN), or just before
// the next shift opened on the same register.
export function closingTime(openAt: Date, now: Date, otherOpenings: Date[] = []): Date {
  const day = caracasDay(openAt);
  if (day === caracasDay(now)) return now;
  const next = otherOpenings
    .filter((d) => d > openAt && caracasDay(d) === day)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  return next ? new Date(next.getTime() - 1000) : new Date(`${day}T23:59:59-04:00`);
}

// From this store time on, a cashier with an open shift is reminded to close it.
const REMIND_FROM: Record<string, string> = { colon: "18:30", "la-fria": "20:00" };

export function closeReminderDue(branch: string, now: Date): boolean {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
  return time >= (REMIND_FROM[branch] ?? "19:00");
}

// What the cashier is told before closing. Never the ADN amounts: knowing them,
// anyone could type whatever makes the shift match.
export function closeWarnings(
  adn: { rowCount: number; pos: number; mobile: number },
  own: { pos: number; mobile: number },
  // The lote is the day's, closed by the last cashier: an earlier shift that registered none is not wrong.
  skipPunto = false,
): string[] {
  if (!adn.rowCount)
    return ["ADN no tiene ventas en el horario de este turno. Revisa que sea la caja correcta y avisa al administrador."];
  const bs = { pos: own.pos, pos_system: adn.pos, mobile: own.mobile, mobile_system: adn.mobile };
  return computeBankDiffs({ money: { bs } } as RegisterBalance)
    .filter(({ label }) => !(skipPunto && label === "Punto"))
    .map(({ label }) =>
    label === "Punto"
      ? "El punto no coincide. Revisa que estén todos los lotes y sus montos."
      : "El pago móvil no coincide. Revisa que estén todos anotados y sus montos.",
  );
}
