import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { OrderLine } from "@/validations/purchase-order.validations";

/** A line born from an invoice row got its product: the next invoice of this supplier is matched with it. */
export function learnFromInvoice(orderId: string, line: OrderLine, b: BusinessBranch, link: { code: string; name: string }) {
  const row = line.source?.[b];
  if (!row) return;
  authFetch(`/api/orders/${orderId}/invoice`, { method: "PUT", body: JSON.stringify({ rows: [{ ...row, link, piezas: line.pieces_per_unit ?? null }] }) }).catch(() => {});
}
