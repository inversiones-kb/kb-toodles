export type Receipt = { date: string; qty: number };
/** One order line waiting for a product: sent on `sentDay` (YYYY-MM-DD), `ordered` pieces (null if uncountable). */
export type Want = { sentDay: string; ordered: number | null };
export type Allocation = { received: number; last: string | null };

/**
 * Shares the reception notes of ONE product among the orders waiting for it, oldest first: a
 * reception counts for the earliest order sent on or before its date that still needs pieces, and
 * is not counted again for a later one. An uncountable order (no pieces) takes everything that
 * arrived after its sending that nobody earlier took.
 * Returns one allocation per `want`, in the same order.
 */
export function allocateReceipts(wants: Want[], receipts: Receipt[]): Allocation[] {
  const left = receipts.map((r) => ({ ...r })).sort((a, b) => a.date.localeCompare(b.date));
  const out: Allocation[] = wants.map(() => ({ received: 0, last: null }));
  const order = wants.map((_, i) => i).sort((a, b) => wants[a].sentDay.localeCompare(wants[b].sentDay) || a - b);
  for (const i of order) {
    const w = wants[i];
    for (const r of left) {
      if (r.date < w.sentDay || r.qty <= 0) continue;
      const need = w.ordered === null ? Infinity : w.ordered - out[i].received;
      if (need <= 0) break;
      const take = Math.min(r.qty, need);
      r.qty -= take;
      out[i].received += take;
      out[i].last = r.date;
    }
  }
  return out;
}
