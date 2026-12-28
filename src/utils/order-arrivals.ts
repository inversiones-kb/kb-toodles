import type { BusinessBranch } from "@/types/businessBranch.types";
import { arrivedQty, cleanName, expectedUnits } from "@/utils/orders.utils";
import type { OrderLine } from "@/validations/purchase-order.validations";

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

/**
 * The products of one store's part of an order that ADN's reception notes do not cover yet (empty = it is all loaded).
 * A product ADN cannot be asked about (no code, or a unit without its pieces) is never taken as loaded.
 * `checked` says how many products there were to cover.
 */
export function pendingInAdn(lines: OrderLine[], branch: BusinessBranch, arrivals: { branch: BusinessBranch; code: string; received: number }[]) {
  const wanted = new Map<string, { name: string; expected: number | null; code: string | null }>();
  for (const l of lines) {
    if (!(l.qty[branch] ?? 0) || arrivedQty(l, branch) <= 0) continue;
    const code = l.links[branch]?.code ?? null;
    const key = code ?? `line:${l.id}`;
    const pieces = expectedUnits(l, branch, true);
    const before = wanted.get(key);
    // Two lines of the same code are one product in ADN.
    const expected = !before ? pieces : before.expected === null || pieces === null ? null : before.expected + pieces;
    wanted.set(key, { name: before?.name ?? cleanName(l.description), expected, code });
  }
  const received = (code: string) => arrivals.filter((a) => a.branch === branch && a.code === code).reduce((n, a) => n + a.received, 0);
  const pending = [...wanted.values()]
    .map((w) => ({ ...w, received: w.code ? received(w.code) : 0 }))
    .filter((w) => !w.code || w.expected === null || w.received < w.expected);
  return { checked: wanted.size, pending };
}
