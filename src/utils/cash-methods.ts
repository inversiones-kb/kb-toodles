// ADN's cash overview rows, added up by payment method. One method can come back in two rows
// (the register's movements and a bank with the same name), so they are summed, never replaced.

const METHODS = {
  "BANCO EFECTIVO PESOS": "pesos",
  "PUNTO DE VENTA": "punto",
  BANESCO: "pago_movil",
  "EFECTIVO BOLIVARES": "efectivo_bs",
  "BANCO DOLARES": "dolares",
} as const;

export type CashByMethod = Record<(typeof METHODS)[keyof typeof METHODS] | "otros" | "pesos_en_otra_moneda", number>;

export const emptyCash = (): CashByMethod => ({ pesos: 0, punto: 0, pago_movil: 0, efectivo_bs: 0, dolares: 0, otros: 0, pesos_en_otra_moneda: 0 });

const round2 = (n: number) => Math.round(n * 100) / 100;

export function sumCashRows(rows: Record<string, unknown>[]): CashByMethod {
  const total = emptyCash();
  for (const row of rows) {
    const method = METHODS[row.NOMBRE as keyof typeof METHODS] ?? "otros";
    total[method] = round2(total[method] + Number(row.MONTO));
    if (method === "pesos") total.pesos_en_otra_moneda = round2(total.pesos_en_otra_moneda + Number(row.MONTOOTRAMONEDA));
  }
  return total;
}

export type Currency = "pesos" | "bolivares" | "dolares";

/** ADN's rows to show for each currency. Dollars are not among them: ADN books them as pesos. */
export const METHODS_OF: Record<Currency, (keyof CashByMethod)[]> = {
  pesos: ["pesos"],
  bolivares: ["punto", "pago_movil", "efectivo_bs"],
  dolares: [],
};

export type Dollars = { usd: number; cop: number; rates: { rate: number; usd: number }[] };

type DollarCount = Partial<Record<"cash1" | "cash2" | "cash3" | "rate1" | "rate2" | "rate3", number>>;

/** The dollars cashiers counted when closing: up to three (rate, amount) pairs per shift. */
export function sumDollars(counts: (DollarCount | undefined)[]): Dollars {
  const rates = new Map<number, number>();
  for (const c of counts) {
    for (const i of [1, 2, 3] as const) {
      const usd = Number(c?.[`cash${i}`] ?? 0);
      const rate = Number(c?.[`rate${i}`] ?? 0);
      if (usd) rates.set(rate, round2((rates.get(rate) ?? 0) + usd));
    }
  }
  const list = [...rates].map(([rate, usd]) => ({ rate, usd })).sort((a, b) => b.rate - a.rate);
  return {
    usd: round2(list.reduce((sum, r) => sum + r.usd, 0)),
    cop: round2(list.reduce((sum, r) => sum + r.usd * r.rate, 0)),
    rates: list,
  };
}
