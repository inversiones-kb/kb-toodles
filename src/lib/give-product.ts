import { learnFromInvoice } from "@/lib/learn-invoice";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { cleanName } from "@/utils/orders.utils";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { toast } from "sonner";

/** A row that still needs her: no product, only a guess, or a cost the paper contradicts. */
export const asks = (l: OrderLine, b: BusinessBranch) => !l.links[b] || !!l.suggested?.[b] || (l.cost_doubt?.[b] !== undefined && !!l.cost);

/** Gives an invoice row its product in a store, and remembers it for the supplier's next invoices. */
export function giveProduct(b: BusinessBranch, line: OrderLine, code: string, name: string, fresh: boolean, suggested = false) {
  const orderId = useOrderStore.getState().order!.id;
  const store = useOrderStore.getState();
  const all = store.order!.lines;
  const same = all.find((l) => l.id !== line.id && l.links[b]?.code === code && (l.qty[b] ?? 0) > 0);
  // Joining two rows would throw away what the store already counted on one of them.
  const counted = (l: OrderLine) => l.counted?.[b] !== undefined || !!l.photo?.[b];
  if (same && !counted(same) && !counted(line)) {
    // A suggestion never joins two rows by itself.
    if (suggested) return;
    // Two rows of the invoice for one product: one line, adding up.
    store.setLines(all.filter((l) => l.id !== line.id).map((l) => (l.id === same.id ? { ...l, qty: { ...l.qty, [b]: l.qty[b]! + line.qty[b]! } } : l)));
    learnFromInvoice(orderId, line, b, { code, name });
    return void toast.success(`Sumado a ${cleanName(same.links[b]!.name)}`);
  }
  store.patchLine(line.id, { links: { ...line.links, [b]: { code, name } }, is_new: { ...line.is_new, [b]: fresh }, suggested: { ...line.suggested, [b]: suggested } });
  if (!suggested) learnFromInvoice(orderId, line, b, { code, name });
}
