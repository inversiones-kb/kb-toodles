import { type DocumentData, type DocumentReference, FieldValue, type Firestore } from "firebase-admin/firestore";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { branchesOf, diffCount, productKeys, supplierKey } from "@/utils/orders.utils";
import type { OrderBody } from "@/validations/purchase-order.validations";

export const ORDERS_COLLECTION = "purchase_orders";
export const MEMORY_COLLECTION = "product_memory";

/**
 * Remembers what an order taught us about each product (links, unit, pieces per bundle, name,
 * block, last cost/supplier/quantity). Called when the order is sent, so drafts never pollute it.
 */
export async function rememberOrder(db: Firestore, order: Pick<OrderBody, "supplier" | "lines">) {
  const at = new Date().toISOString();
  const supplier = order.supplier.trim();
  const key = supplierKey(supplier);
  const batch = db.batch();
  const ref = (branch: string, code: string) => db.collection(MEMORY_COLLECTION).doc(`${branch}:${code}`);

  for (const l of order.lines) {
    for (const b of BUSINESS_BRANCHES) {
      const mine = l.links[b];
      if (!mine) continue;
      const other = BUSINESS_BRANCHES.find((x) => x !== b)!;
      const twin = l.links[other];
      const qty = l.qty[b];
      const data: Record<string, unknown> = { branch: b, code: mine.code, updated_at: at };
      // The link is remembered even for a branch that wasn't ordered; unlinking forgets it.
      if (twin) data.link = { code: twin.code, name: twin.name };
      else if (l.pair_off) data.link = FieldValue.delete();
      if (qty) {
        data.unit = l.unit;
        data.description = l.description;
        data.group = l.group;
        if (l.pieces_per_unit != null) data.pieces_per_unit = l.pieces_per_unit;
        data.last = { qty, cost: l.cost ?? null, pieces_per_unit: l.pieces_per_unit ?? null, supplier: supplier || null, at };
        if (key && (l.cost != null || l.pieces_per_unit != null)) {
          data.by_supplier = { [key]: { cost: l.cost ?? null, pieces_per_unit: l.pieces_per_unit ?? null, supplier, at } };
        }
      }
      batch.set(ref(b, mine.code), data, { merge: true });
    }
  }
  await batch.commit();
}

/** An empty draft as it is stored. */
export function newDraft(uid: string) {
  const now = new Date().toISOString();
  return {
    ref: "",
    supplier: "",
    status: "DRAFT" as const,
    lines: [] as OrderBody["lines"],
    branches: [],
    line_count: 0,
    product_keys: [],
    created_at: now,
    updated_at: now,
    sent_at: null,
    received_at: null,
    rectified_at: null,
    diff_count: 0,
    created_by: uid,
    is_deleted: false,
  };
}

/** An order with everything derived from it (counts, branches, dates). */
function orderFields(previous: DocumentData, body: OrderBody) {
  const now = new Date().toISOString();
  const arrived = body.status === "RECEIVED" || body.status === "RECTIFIED";
  return {
    ...body,
    received_by: body.received_by ?? "",
    rectified_by: body.rectified_by ?? "",
    diff_count: arrived ? diffCount(body.lines) : 0,
    branches: branchesOf(body.lines),
    line_count: body.lines.length,
    product_keys: productKeys(body.lines),
    updated_at: now,
    sent_at: body.status === "DRAFT" ? null : (previous.sent_at ?? now),
    received_at: arrived ? (previous.received_at ?? now) : null,
    rectified_at: body.status === "RECTIFIED" ? (previous.rectified_at ?? now) : null,
  };
}

export async function saveOrder(ref: DocumentReference, previous: DocumentData, body: OrderBody) {
  await ref.update(orderFields(previous, body));
}

/** A new order already filled in, in one write: a failure leaves no empty draft behind. */
export async function createOrder(ref: DocumentReference, uid: string, body: OrderBody) {
  const draft = newDraft(uid);
  await ref.set({ ...draft, ...orderFields(draft, body) });
}
