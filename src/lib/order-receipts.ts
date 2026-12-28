import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { receiptsSql } from "@/lib/adn-inventory-queries";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { allocateReceipts, type Receipt } from "@/utils/order-arrivals";
import { arrivedQty, expectedUnits } from "@/utils/orders.utils";
import type { OrderLine, OrderStatus, PurchaseOrder } from "@/validations/purchase-order.validations";

export type LineArrival = {
  branch: BusinessBranch;
  code: string;
  name: string;
  /** Pieces expected in ADN (what arrived, once the goods are in; else what was ordered), or null when the unit doesn't say how many pieces it holds. */
  ordered: number | null;
  qty: number;
  unit: string;
  /** Pieces ADN registered in reception notes for this order (see allocateReceipts). */
  received: number;
  last_date: string | null;
};

type SentOrder = { id: string; status: OrderStatus; stages?: PurchaseOrder["stages"]; sent_at: string | null; lines: OrderLine[] };

const RECTIFIED_WATCH_DAYS = 45;

/**
 * Orders whose goods ADN may still have to register: sent, received, and rectified ones from the last weeks.
 * `loaded` also brings the recently loaded ones: their reception notes are theirs, not a later order's.
 */
export async function trackedOrders(loaded = false): Promise<PurchaseOrder[]> {
  if (!adminDb) return [];
  const snap = await adminDb.collection(ORDERS_COLLECTION).where("status", "in", ["SENT", "ARRIVED", "COUNTED", "RECTIFIED", ...(loaded ? ["LOADED"] : [])]).get();
  const cutoff = Date.now() - RECTIFIED_WATCH_DAYS * 864e5;
  return snap.docs
    .filter((d) => !d.data().is_deleted && (!["RECTIFIED", "LOADED"].includes(d.data().status) || Date.parse(d.data().rectified_at ?? "") >= cutoff))
    .map((d) => ({ id: d.id, ...d.data() }) as PurchaseOrder);
}

/**
 * What ADN's reception notes (NRC) registered for each sent order's products, from the day the order
 * was sent. Several orders waiting for the same product share what arrived, oldest first, so one
 * delivery is never credited twice. Read-only: it only informs; whoever receives the goods marks the
 * order as received. Pass every sent order, not just the one you want: earlier ones take their share first.
 */
export async function arrivalsOfOrders(orders: SentOrder[], branches: readonly BusinessBranch[] = BUSINESS_BRANCHES): Promise<Map<string, LineArrival[]>> {
  const sent = orders.filter((o) => o.sent_at);
  const result = new Map<string, LineArrival[]>(sent.map((o) => [o.id, []]));
  await Promise.all(
    branches.map(async (branch) => {
      // Goods are in once THIS store says so, whatever the other one is doing.
      const arrived = (o: SentOrder) => (o.stages?.[branch] ?? o.status) !== "SENT";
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
          wants.map((w) => ({ sentDay: w.sentDay, ordered: expectedUnits(w.line, branch, arrived(w.order)) })),
          receipts.get(code) ?? [],
        );
        wants.forEach((w, i) =>
          result.get(w.order.id)!.push({
            branch,
            code,
            name: w.line.description || w.line.links[branch]!.name,
            ordered: expectedUnits(w.line, branch, arrived(w.order)),
            qty: arrived(w.order) ? arrivedQty(w.line, branch) : w.line.qty[branch]!,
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
