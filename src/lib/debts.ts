import { adminDb } from "@/config/firebase-admin";
import { INVOICES_COLLECTION } from "@/lib/invoice-imports";
import { invoiceTotal, paperDay, type Debt, type OrderInvoice } from "@/utils/debts";
import { currencyOf, unitPrice, type InvoiceImport } from "@/utils/invoice-import";

// Server only: firestore.rules has nothing for these collections, so browsers cannot touch them.
export const debtsCol = () => adminDb!.collection("debts");
export const liveDebts = async (orderId?: string) =>
  (await (orderId ? debtsCol().where("order_id", "==", orderId) : debtsCol()).get()).docs.filter((d) => !d.data().is_deleted).map((d) => ({ ...d.data(), id: d.id }) as Debt);

/** The scanned invoices of one order, one per store, as a debt would take them. */
export async function scannedInvoices(orderId: string): Promise<OrderInvoice[]> {
  const col = adminDb!.collection(INVOICES_COLLECTION);
  const docs = (await col.where("order_id", "==", orderId).get()).docs.map(
    (d) => d.data() as InvoiceImport & { pending?: unknown; used?: boolean },
  );
  // A reading she threw away has nothing waiting, nothing linked and was never used.
  const live = docs.filter((i) => i.order_id && (i.pending || i.used || i.lineas.some((l) => l.link)));
  const groups = new Map<string, typeof live>();
  for (const i of live) groups.set(String(i.branch), [...(groups.get(String(i.branch)) ?? []), i]);
  return [...groups.values()].map((pages) => ({
    order_id: pages[0].order_id!,
    branch: pages[0].branch,
    supplier: pages.map((p) => p.proveedor).find(Boolean) ?? "",
    number: pages.map((p) => p.numero).find(Boolean) ?? "",
    date: pages.map((p) => paperDay(p.fecha ?? "")).find(Boolean) ?? "",
    currency: currencyOf(pages[0]),
    photo: pages.map((p) => p.photo_path).find(Boolean) ?? "",
    ...invoiceTotal(pages.map((p) => ({ total_factura: p.total_factura, rows: p.lineas.reduce((s, l) => s + (l.total_linea ?? (unitPrice(l) ?? 0) * (l.cantidad ?? 0)), 0) }))),
  }));
}
