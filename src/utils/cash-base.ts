// Pesos every register keeps overnight for the next day, in bills and coins.
export const BASE_COP = 500_000;
export const BASE_BILLS = [2000, 5000, 10000, 20000, 50000] as const;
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
