import { adnQuery } from "@/lib/adn";
import { receiptsSql } from "@/lib/adn-inventory-queries";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { allocateReceipts, type Receipt } from "@/utils/order-arrivals";
import { orderedUnits } from "@/utils/orders.utils";
import type { OrderLine } from "@/validations/purchase-order.validations";

export type LineArrival = {
  branch: BusinessBranch;
  code: string;
  name: string;
  /** Pieces ordered, or null when the unit doesn't say how many pieces it holds. */
  ordered: number | null;
  qty: number;
  unit: string;
  /** Pieces ADN registered in reception notes for this order (see allocateReceipts). */
  received: number;
  last_date: string | null;
};

type SentOrder = { id: string; sent_at: string | null; lines: OrderLine[] };

/**
 * What ADN's reception notes (NRC) registered for each sent order's products, from the day the order
 * was sent. Several orders waiting for the same product share what arrived, oldest first, so one
 * delivery is never credited twice. Read-only: it only informs; whoever receives the goods marks the
 * order as received. Pass every sent order, not just the one you want: earlier ones take their share first.
 */
export async function arrivalsOfOrders(orders: SentOrder[]): Promise<Map<string, LineArrival[]>> {
  const sent = orders.filter((o) => o.sent_at);
  const result = new Map<string, LineArrival[]>(sent.map((o) => [o.id, []]));
  await Promise.all(
    BUSINESS_BRANCHES.map(async (branch) => {
      // Every (order, line) of this branch, grouped by product code.
      const byCode = new Map<string, { order: SentOrder; line: OrderLine; sentDay: string }[]>();
      for (const o of sent) {
        for (const line of o.lines) {
          if (!line.links[branch] || !line.qty[branch]) continue;
          const list = byCode.get(line.links[branch]!.code) ?? [];
          list.push({ order: o, line, sentDay: caracasDay(new Date(o.sent_at!)) });
          byCode.set(line.links[branch]!.code, list);
        }
      }
      if (!byCode.size) return;
      const since = [...byCode.values()].flat().map((x) => x.sentDay).sort()[0];
      const codes = [...byCode.keys()];
      const rows = await adnQuery(branch, receiptsSql(codes.length), [...codes, since]);
      const receipts = new Map<string, Receipt[]>();
      for (const r of rows) {
        const list = receipts.get(String(r.code)) ?? [];
        list.push({ date: String(r.date), qty: Number(r.qty) });
        receipts.set(String(r.code), list);
      }
      for (const [code, wants] of byCode) {
        const alloc = allocateReceipts(
          wants.map((w) => ({ sentDay: w.sentDay, ordered: orderedUnits(w.line, branch) })),
          receipts.get(code) ?? [],
        );
        wants.forEach((w, i) =>
          result.get(w.order.id)!.push({
            branch,
            code,
            name: w.line.description || w.line.links[branch]!.name,
            ordered: orderedUnits(w.line, branch),
            qty: w.line.qty[branch]!,
            unit: w.line.unit,
            received: alloc[i].received,
            last_date: alloc[i].last,
          }),
        );
      }
    }),
  );
  return result;
}
