import { labelStep } from "@/utils/label-status";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { newDraft, ORDERS_COLLECTION as COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { autoRef } from "@/utils/orders.utils";
import { PurchaseOrderSummary } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });

// GET /api/orders — summaries of every order that isn't deleted, newest first.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return unauthorized();
  const snapshot = await adminDb
    .collection(COLLECTION)
    .where("is_deleted", "==", false)
    .select("ref", "supplier", "status", "branches", "line_count", "diff_count", "adn_loaded", "reception", "stages", "product_keys", "created_at", "updated_at", "lines", "adn_done", "labels_printed", "labels_stuck")
    .get();
  // ponytail: sorted here to avoid a composite index; paginate if orders pile up.
  const orders = snapshot.docs
    .map((d) => {
      const { lines = [], adn_done, labels_printed, labels_stuck, ...data } = d.data();
      const steps = BUSINESS_BRANCHES.map((b) => [b, labelStep({ lines, stages: data.stages, adn_done, labels_printed, labels_stuck }, b)] as const);
      const unlabeled = steps.filter(([, step]) => step === "print").map(([b]) => b);
      const unstuck = steps.filter(([, step]) => step === "stick").map(([b]) => b);
      // When it was finished: the last thing done to it, loaded into ADN or labels stuck. Old orders have neither.
      const done_at = [adn_done, labels_stuck].flatMap((x) => Object.values(x ?? {}) as { at: string }[]).map((x) => x.at).sort().pop();
      return { id: d.id, ...data, done_at, unlabeled, unstuck, product_keys: data.product_keys ?? [], auto_ref: autoRef(lines) } as PurchaseOrderSummary;
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return NextResponse.json({ success: true, orders });
}

// POST /api/orders {invoice_branch?} — a new empty draft; the editor fills it in as she works, or the invoice of that store does.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return unauthorized();
  const asked = (await request.json().catch(() => null))?.invoice_branch;
  const doc = { ...newDraft(uid), ...(BUSINESS_BRANCHES.includes(asked) ? { from_invoice: { [asked]: true } } : {}) };
  const ref = await adminDb.collection(COLLECTION).add(doc);
  const { is_deleted, created_by, branches, line_count, product_keys, diff_count, ...order } = doc;
  return NextResponse.json({ success: true, order: { id: ref.id, ...order } });
}
