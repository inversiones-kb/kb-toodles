// Pesos every register keeps overnight for the next day, in bills and coins.
export const BASE_COP = 500_000;
export const BASE_BILLS = [2000, 5000, 10000, 20000, 50000] as const;
export const COUNT_BILLS = [2000, 5000, 10000, 20000, 50000, 100000] as const;
export const EMPTY_BASE = { b2000: 0, b5000: 0, b10000: 0, b20000: 0, b50000: 0, coins: 0 };

const pesos = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

// `base` holds how many bills of each value, plus the coins as an amount.
export const baseTotal = (base: Record<string, unknown> = {}) =>
  BASE_BILLS.reduce((sum, bill) => sum + bill * Number(base[`b${bill}`] || 0), Number(base.coins || 0));

export function baseStatus(total: number): { ok: boolean; text: string } {
  if (!total) return { ok: false, text: "Todavía no has contado la base." };
  const diff = total - BASE_COP;
  if (diff > 0)
    return { ok: false, text: `Te sobran ${pesos.format(diff)}. Sácalos de la base y súmalos a las ventas.` };
  if (diff < 0) return { ok: false, text: `Te faltan ${pesos.format(-diff)} para completar la base.` };
  return { ok: true, text: `Base lista: ${pesos.format(BASE_COP)}.` };
}

export type BaseCount = { b2000: number; b5000: number; b10000: number; b20000: number; b50000: number; b100000?: number; coins: number };

// Everything counted at close, 100.000 included (they never belong to the base, they always go to sales).
export const countTotal = (c: BaseCount) => baseTotal(c) + 100000 * (c.b100000 ?? 0);

const MIN_CHANGE_BILLS = 3; // the base always keeps at least this many 10.000 and 20.000 (if there are that many)

/**
 * What to put back in the drawer so the base is EXACTLY BASE_COP, and what goes to the sales bag.
 * Owner order (2026-12-17): keep the most coins possible (they cost more), then the most 2.000 and 5.000,
 * then 10.000 and 20.000 half and half (always at least 3 of each), and 50.000 only if that is not enough.
 * What must leave is only what makes the sum exact (an odd part of the coins can only leave as coins).
 * `exact: false` = there is not enough cash to make the base (everything stays, `short` is what is missing).
 */
export function planBase(have: BaseCount): { keep: BaseCount; sale: BaseCount; exact: boolean; short: number } {
  const fixed = have.coins + 2000 * have.b2000 + 5000 * have.b5000;
  const need10 = Math.min(MIN_CHANGE_BILLS, have.b10000);
  const need20 = Math.min(MIN_CHANGE_BILLS, have.b20000);
  type Plan = { a: number; b: number; d: number; e: number; f: number; g: number };
  let best: Plan | null = null;
  let bestScore: number[] = [];
  for (let d = 0; d <= have.b50000; d++)
    for (let a = need10; a <= have.b10000; a++)
      for (let b = need20; b <= have.b20000; b++) {
        const x = BASE_COP - 10000 * a - 20000 * b - 50000 * d; // what coins + 2.000 + 5.000 must cover
        if (x < 0) break; // more 20.000 only makes it worse
        if (x > fixed) continue;
        for (let f = have.b5000; f >= 0; f--)
          for (let e = have.b2000; e >= 0; e--) {
            const g = x - 2000 * e - 5000 * f; // coins kept
            if (g < 0) continue;
            if (g > have.coins) break;
            // Owner order (smaller is better): 50.000 only if needed; keep the most coins (coins cost more);
            // then the most 2.000/5.000; then 10.000 and 20.000 half and half.
            const score = [d, have.coins - g, 2000 * (have.b2000 - e) + 5000 * (have.b5000 - f), Math.abs(10000 * a - 20000 * b), have.b5000 - f];
            if (!best || score.some((s, i) => (s !== bestScore[i] ? s < bestScore[i] : false) && score.slice(0, i).every((v, j) => v === bestScore[j]))) {
              best = { a, b, d, e, f, g };
              bestScore = score;
            }
          }
      }
  if (!best) {
    const total = baseTotal(have);
    return { keep: { ...have }, sale: { ...EMPTY_BASE }, exact: false, short: Math.max(0, BASE_COP - total) };
  }
  const keep: BaseCount = { b100000: 0, b2000: best.e, b5000: best.f, b10000: best.a, b20000: best.b, b50000: best.d, coins: best.g };
  const sale: BaseCount = {
    b100000: have.b100000 ?? 0,
    b2000: have.b2000 - keep.b2000, b5000: have.b5000 - keep.b5000, b10000: have.b10000 - keep.b10000,
    b20000: have.b20000 - keep.b20000, b50000: have.b50000 - keep.b50000, coins: have.coins - keep.coins,
  };
  return { keep, sale, exact: true, short: 0 };
}

export const EMPTY_COUNT = { ...EMPTY_BASE, b100000: 0 };
