import { RegisterBalance } from "@/validations/registerBalance.validations";

// 3.000 COP grace interval — small rounding differences between the
// cashier's count and ADN's system total don't count as a real mismatch.
export const RECONCILIATION_GRACE_COP = 3000;

/**
 * Cash-counted total vs. what ADN's system reported for the same shift.
 * Only meaningful once `status === "CHECKED"` (the system side isn't
 * populated before that) — callers should check status themselves.
 */
export function computeRegisterBalanceDiff(balance: RegisterBalance) {
  const usd1 = balance.money.usd.cash1 * balance.money.usd.rate1;
  const usd2 = balance.money.usd.cash2 * balance.money.usd.rate2;
  const usd3 = balance.money.usd.cash3 * balance.money.usd.rate3;

  const totalCop =
    balance.money.cop.cash + usd1 + usd2 + usd3 + balance.total_expenses;
  // Cashiers sometimes ring COP cash under "EFECTIVO BOLIVARES"; the admin
  // sets a per-doc COP-per-Bs rate to fold that amount back into the COP side.
  const misfiledCop =
    (balance.money.bs.cash_system ?? 0) * (balance.money.bs.cash_cop_rate ?? 0);
  const diff = totalCop - (balance.money.cop.system + misfiledCop);

  return {
    totalCop,
    diff,
    isBalanced: Math.abs(diff) <= RECONCILIATION_GRACE_COP,
  };
}

/** Nothing to correct: cash within the grace interval, and punto and pago móvil match ADN. */
export const isCleanShift = (balance: RegisterBalance, sameDay: RegisterBalance[] = []) =>
  computeRegisterBalanceDiff(balance).isBalanced && !computeBankDiffs(balance, sameDay).length;

export type BankDiff = { label: "Punto" | "Pago móvil"; own: number; adn: number; diff: number };

const dateOf = (v: unknown): Date =>
  (v as { toDate?: () => Date })?.toDate?.() ?? new Date(v as string);
const dayOf = (v: unknown) => {
  const d = dateOf(v);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Caracas" }).format(d);
};

const PENDING_WAIT_MS = 3 * 864e5;

/**
 * The card terminal closes ONE batch (lote) per register per day, and the last cashier registers all of
 * it, while ADN splits the sales by shift. So with several shifts the punto only matches for the whole
 * register-day: this returns that day's sums and whether `balance` is the last shift (the one that
 * carries the difference). `waiting`: another shift of that day is still open or waiting for ADN
 * (PENDING, up to 3 days: older ones are forgotten phantoms), so the day cannot be judged yet.
 * null when the register had a single shift that day or no punto at all.
 */
export function dayPunto(balance: RegisterBalance, sameDay: RegisterBalance[], now = Date.now()) {
  if (sameDay.length < 2) return null;
  const day = dayOf(balance.open_at);
  const all = sameDay
    .filter(
      (b) =>
        !b.is_deleted &&
        b.branch === balance.branch &&
        b.checkout_number === balance.checkout_number &&
        dayOf(b.open_at) === day,
    )
    .sort((a, b) => dateOf(a.open_at).getTime() - dateOf(b.open_at).getTime());
  if (all.length < 2) return null;
  const shifts = all.filter((b) => b.status === "CHECKED");
  const waiting = all.some(
    (b) =>
      b.status === "OPEN" ||
      (b.status === "PENDING" && now - dateOf(b.closed_at ?? b.open_at).getTime() <= PENDING_WAIT_MS),
  );
  const sum = (f: (b: RegisterBalance) => unknown) => shifts.reduce((t, b) => t + Number(f(b) ?? 0), 0);
  const own = sum((b) => b.money.bs.pos);
  const adn = sum((b) => b.money.bs.pos_system);
  if (!own && !adn) return null; // no punto that day: nothing to explain
  return {
    shifts: all.length,
    own,
    adn,
    diff: own - adn,
    waiting,
    isLast: shifts[shifts.length - 1]?.id === balance.id,
  };
}

/**
 * Card terminal and mobile payments (Bs) against ADN. They come from a machine, so they must match
 * exactly: only a few cents of conversion rounding are forgiven. Only the mismatches are returned.
 * Pass `sameDay` (the register's other shifts) so the punto is judged for the whole day, see dayPunto.
 */
export function computeBankDiffs(balance: RegisterBalance, sameDay: RegisterBalance[] = []): BankDiff[] {
  const bs = balance.money.bs;
  const day = dayPunto(balance, sameDay);
  return (
    [
      ["Punto", bs.pos, bs.pos_system],
      ["Pago móvil", bs.mobile, bs.mobile_system],
    ] as const
  ).flatMap(([label, own, adn]) => {
    let o = Number(own ?? 0);
    let a = Number(adn ?? 0);
    if (label === "Punto" && day) {
      if (day.waiting || !day.isLast) return []; // judged only once the whole day is in, on its last shift
      [o, a] = [day.own, day.adn];
    }
    const diff = o - a;
    return Math.abs(diff) > 0.05 ? [{ label, own: o, adn: a, diff }] : [];
  });
}
