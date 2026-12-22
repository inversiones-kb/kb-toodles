import { arrivalsOfOrders, trackedOrders } from "@/lib/order-receipts";
import type { BusinessBranch } from "@/types/businessBranch.types";

export type InTransit = {
  /** Pieces still expected from sent orders (not arrived yet). */
  way: number;
  /** Pieces in the warehouse (order received or rectified) that ADN hasn't registered yet. */
  deposit: number;
  /** Some order has no way to turn its quantity into pieces: it is "pedido" but not countable. */
  unknown: boolean;
  /** Pieces ADN's stock already holds from orders loaded ahead of the goods: on the way, not on the shelf. Never added to the stock. */
  loaded: number;
  orders: { id: string; ref: string; supplier: string }[];
};

/** By product code, what orders still have pending in ADN for one branch. */
export async function inTransit(branch: BusinessBranch): Promise<Record<string, InTransit>> {
  const orders = await trackedOrders();
  const items: Record<string, InTransit> = {};
  const arrivals = await arrivalsOfOrders(orders);
  for (const o of orders) {
    for (const a of (arrivals.get(o.id) ?? []).filter((x) => x.branch === branch)) {
      const item = (items[a.code] ??= { way: 0, deposit: 0, loaded: 0, unknown: false, orders: [] });
      let counts = false;
      if ((o.stages?.[branch] ?? "SENT") === "SENT" && o.adn_loaded?.[branch]) {
        // The note already put it in ADN's stock: whatever the receipts say, it has not arrived.
        if (a.ordered) {
          item.loaded += a.ordered;
          counts = true;
        }
      } else if (a.ordered !== null) {
        const left = Math.max(0, a.ordered - a.received);
        if (left > 0) {
          item[(o.stages?.[branch] ?? "SENT") === "SENT" ? "way" : "deposit"] += left;
          counts = true;
        }
      } else if (a.received === 0 && a.qty > 0) {
        item.unknown = true;
        counts = true;
      }
      if (counts && !item.orders.some((x) => x.id === o.id)) item.orders.push({ id: o.id, ref: o.ref, supplier: o.supplier });
    }
  }
  for (const [code, t] of Object.entries(items)) if (!t.way && !t.deposit && !t.loaded && !t.unknown) delete items[code];
  return items;
}
