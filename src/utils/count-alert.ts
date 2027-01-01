import { BUSINESS_BRANCH_MAP, BusinessBranch } from "../types/businessBranch.types";
import type { PurchaseOrder } from "../validations/purchase-order.validations";
import { countedUnits, expectedUnits } from "./orders.utils";

/** The notice to the admin when an employee finishes counting a store's part of an order. */
export function countNotice(order: Pick<PurchaseOrder, "id" | "supplier" | "lines">, b: BusinessBranch, who: string) {
  const mine = order.lines.filter((l) => (l.qty[b] ?? 0) > 0);
  // The same two things the review screen shows as a difference: another amount, or something she did not order.
  const off = mine.filter((l) => countedUnits(l, b) !== expectedUnits(l, b, false) || l.ordered?.[b] === 0).length;
  return {
    title: `Conteo listo · ${BUSINESS_BRANCH_MAP[b].title}`,
    body: `${order.supplier || "Sin proveedor"} · ${mine.length} ${mine.length === 1 ? "producto" : "productos"} · contó ${who.split(" ")[0]}. ${off ? `${off} con diferencia.` : "Todo coincide."}`,
    url: `/${b}/dashboard/pedidos/${order.id}`,
    tag: `conteo-${order.id}-${b}`,
  };
}
