// First sale of the day that no shift of this register can claim: anything after
// the latest closing time (or any sale, if nobody has closed yet). Times are
// HH:MM:SS, store local time.
export function firstUnclaimedSale(sales: string[], closes: string[]): string | null {
  const lastClose = closes.reduce((a, b) => (b > a ? b : a), "");
  return sales.filter((s) => s > lastClose).sort()[0] ?? null;
}
