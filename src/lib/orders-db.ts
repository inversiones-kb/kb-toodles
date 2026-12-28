import { signalReception } from "@/lib/reception-signal";
import { type DocumentData, type DocumentReference, FieldValue, type Firestore } from "firebase-admin/firestore";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { branchesOf, diffCount, productKeys, supplierKey } from "@/utils/orders.utils";
import { derive, storesOf } from "@/utils/order-stage";
import type { OrderBody } from "@/validations/purchase-order.validations";

export const ORDERS_COLLECTION = "purchase_orders";
export const MEMORY_COLLECTION = "product_memory";

/**
 * Remembers what an order taught us about each product (links, unit, pieces per bundle, name,
 * block, last cost/supplier/quantity). Called when the order is sent, so drafts never pollute it.
 */
export async function rememberOrder(db: Firestore, order: Pick<OrderBody, "supplier" | "lines">, at = new Date().toISOString()) {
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

/**
 * Orders saved before stages existed only have a status: rectified means every store was checked, loaded means every
 * store was loaded. Without this a re-save would send them back to "on its way".
 */
function withLegacy(previous: DocumentData, body: OrderBody) {
  const merged = { ...previous, ...body } as Parameters<typeof derive>[0];
  if (previous.stages || (previous.status !== "RECTIFIED" && previous.status !== "LOADED" && previous.status !== "RECEIVED")) return merged;
  const at = previous.rectified_at ?? previous.received_at ?? previous.updated_at ?? new Date().toISOString();
  const by = previous.rectified_by || previous.received_by || "Administración";
  const mark = Object.fromEntries(storesOf(body.lines).map((b) => [b, { at, by }]));
  const counted = { ...merged, arrival: { ...mark, ...merged.arrival } };
  if (previous.status === "RECEIVED") return counted;
  return { ...counted, reviewed: { ...mark, ...merged.reviewed }, ...(previous.status === "LOADED" ? { adn_done: { ...mark, ...merged.adn_done } } : {}) };
}

/** An order with everything derived from it (counts, branches, dates). */
function orderFields(previous: DocumentData, body: OrderBody) {
  const now = new Date().toISOString();
  // A sent order's status is derived from what happened in each store; only Borrador/Enviado come from the editor.
  const { status, stages } = body.status === "DRAFT" ? { status: "DRAFT" as const, stages: {} } : derive(withLegacy(previous, body));
  const arrived = status !== "DRAFT" && status !== "SENT";
  return {
    ...body,
    status,
    stages,
    received_by: body.received_by ?? "",
    rectified_by: body.rectified_by ?? "",
    diff_count: arrived ? diffCount(body.lines) : 0,
    branches: branchesOf(body.lines),
    line_count: body.lines.length,
    product_keys: productKeys(body.lines),
    updated_at: now,
    sent_at: status === "DRAFT" ? null : (previous.sent_at ?? now),
    received_at: arrived ? (previous.received_at ?? now) : null,
    rectified_at: status === "RECTIFIED" || status === "LOADED" ? (previous.rectified_at ?? now) : null,
  };
}

/**
 * The editor saves the whole order, but the warehouse writes to it too (counts, photos, arrivals) while the admin has
 * the page open. What the warehouse owns is kept from the stored order, so a stale page never erases it.
 */
function keepWarehouse(previous: DocumentData, body: OrderBody): OrderBody {
  const before = new Map<string, OrderBody["lines"][number]>((previous.lines ?? []).map((l: OrderBody["lines"][number]) => [l.id, l]));
  const lines = body.lines.map((l) => {
    const p = before.get(l.id);
    if (!p) return l;
    const { counted, photo, photo_at, recount, ...rest } = l;
    void counted; void photo; void photo_at; void recount;
    // A recount the admin asked for is cleared by the employee counting again: keep that if the page had not seen the new count yet.
    const sawCount = JSON.stringify(l.counted ?? null) === JSON.stringify(p.counted ?? null);
    const keepRecount = sawCount ? l.recount : p.recount;
    return {
      ...rest,
      ...(p.counted ? { counted: p.counted } : {}),
      ...(p.photo ? { photo: p.photo } : {}),
      ...(p.photo_at ? { photo_at: p.photo_at } : {}),
      ...(keepRecount ? { recount: keepRecount } : {}),
    };
  });
  // What the store found while the page was open is not in its copy yet.
  const sent = new Set([...body.lines.map((l) => l.id), ...(body.resolved ?? [])]);
  const unseen = ([...before.values()] as OrderBody["lines"]).filter((l) => !sent.has(l.id) && Object.values(l.found ?? {}).some(Boolean));
  return { ...body, lines: [...lines, ...unseen], arrival: { ...previous.arrival, ...body.arrival } };
}

/** Saves the editor's order and returns the status and stages the server derived from it (the page adopts them). */
export async function saveOrder(ref: DocumentReference, previous: DocumentData, body: OrderBody) {
  const fields = orderFields(previous, keepWarehouse(previous, body));
  await ref.update(fields);
  // Drafts never reach the warehouse.
  if (fields.status !== "DRAFT") await signalReception(storesOf(body.lines));
  return { status: fields.status, stages: fields.stages };
}

/** A new order already filled in, in one write: a failure leaves no empty draft behind. */
export async function createOrder(ref: DocumentReference, uid: string, body: OrderBody) {
  const draft = newDraft(uid);
  await ref.set({ ...draft, ...orderFields(draft, body) });
}
