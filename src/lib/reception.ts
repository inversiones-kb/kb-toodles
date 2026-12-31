import { invoicePlace } from "@/utils/invoice-place";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { cleanName, piecesPerUnit, canonicalUnit } from "@/utils/orders.utils";
import { labelStep } from "@/utils/label-status";
import { isCounted, sampleState, stageOf, storesOf, wantsPhoto } from "@/utils/order-stage";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";

export { isCounted };

/**
 * The warehouse employee identifies with their ID number, like the attendance post: a person of this store's payroll
 * (not gone, not suspended). The count only saves quantities, never changes the order's status, and shows no costs.
 */
export async function receptionEmployee(branch: unknown, docNumber: unknown) {
  const doc = Number(docNumber);
  if (!adminDb || !BUSINESS_BRANCHES.includes(branch as BusinessBranch) || !Number.isInteger(doc) || doc < 1 || doc > 999_999_999) return null;
  const found = await adminDb.collection("employees").where("doc_number", "==", doc).where("is_deleted", "==", false).get();
  const d = found.docs.find((x) => x.data().branch === branch && x.data().status !== "TERMINATED" && x.data().status !== "SUSPENDED");
  return d ? { id: d.id, name: `${String(d.data().name ?? "").split(" ")[0]} ${String(d.data().last_name ?? "").split(" ")[0]}`.trim() } : null;
}

/** Pieces in one order unit, or null when the unit does not say (then the store counts in that unit). */
export const factorOf = (l: OrderLine) => piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);

export function receptionLines(order: PurchaseOrder, branch: BusinessBranch) {
  // More than one page: the row alone does not say where to look.
  const pages = [...new Set(order.lines.flatMap((l) => l.source?.[branch]?.invoice ?? []))];
  return order.lines
    .filter((l) => (l.qty[branch] ?? 0) > 0)
    .map((l) => {
      const factor = factorOf(l);
      const got = l.recount?.[branch] || l.counted?.[branch] === undefined ? undefined : l.counted[branch]! + (l.merged?.[branch] ?? 0);
      return {
        id: l.id,
        /** Where it is on the paper: the supplier's reference, or else the row number. */
        place: invoicePlace(l.source?.[branch], pages),
        name: cleanName(l.description || l.links[branch]?.name || "Sin descripción"),
        code: l.links[branch]?.code ?? "",
        /** ADN's name of that code: what he recognizes it by. */
        adn: l.links[branch]?.name ?? "",
        group: l.group,
        /** What the store counts in: single pieces when the unit says how many, else the order unit. The quantity ordered is never sent: the count is blind. */
        label: factor ? "unidades" : l.unit || "unidades",
        counted: got === undefined ? null : factor ? Math.round(got * factor) : got,
        recount: !!l.recount?.[branch],
        /** Counted before: a new product on the order is counted for the first time, not again. */
        again: l.counted?.[branch] !== undefined,
        /** He added it himself and she has not said what it is yet. */
        found: !!l.found?.[branch],
        /** Not on her order: its code is what the label needs. */
        extra: l.ordered?.[branch] === 0,
        was: l.was?.[branch],
        photo: !!l.photo?.[branch],
        rephoto: wantsPhoto(l, branch),
        photo_at: l.photo_at?.[branch],
        /** Samples the admin asked to be taken to her (units; 0 = none, or not sent yet). */
        aside: sampleState(l, branch) === "asked" ? Number(l.set_aside?.[branch]) : 0,
        note: l.receipt_note?.trim() || undefined,
      };
    });
}

/** Orders whose part for this store is still with the warehouse: on its way, in the warehouse, counted (the admin may ask for a recount) or waiting for its labels. */
export async function sentOrders(branch: BusinessBranch) {
  // ponytail: reads finished orders too and drops them here; query by date once there are hundreds.
  const snap = await adminDb!.collection(ORDERS_COLLECTION).where("status", "in", ["SENT", "ARRIVED", "COUNTED", "RECTIFIED", "LOADED"]).get();
  return snap.docs
    .filter((d) => !d.data().is_deleted)
    .map((d) => ({ id: d.id, ...d.data() }) as PurchaseOrder)
    .filter((o) => storesOf(o.lines).includes(branch) && (["SENT", "ARRIVED", "COUNTED"].includes(stageOf(o, branch)) || labelStep(o, branch) !== null));
}
