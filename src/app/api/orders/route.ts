import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION as COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { PurchaseOrderSummary } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });

// GET /api/orders — summaries of every order that isn't deleted, newest first.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return unauthorized();
  const snapshot = await adminDb
    .collection(COLLECTION)
    .where("is_deleted", "==", false)
    .select("ref", "supplier", "status", "branches", "line_count", "diff_count", "product_keys", "created_at", "updated_at")
    .get();
  // ponytail: sorted here to avoid a composite index; paginate if orders pile up.
  const orders = snapshot.docs
    .map((d) => ({ id: d.id, ...d.data(), product_keys: d.data().product_keys ?? [] }) as PurchaseOrderSummary)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return NextResponse.json({ success: true, orders });
}

// POST /api/orders — a new empty draft; the editor fills it in as she works.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return unauthorized();
  const now = new Date().toISOString();
  const doc = {
    ref: "",
    supplier: "",
    status: "DRAFT",
    lines: [],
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
  const ref = await adminDb.collection(COLLECTION).add(doc);
  const { is_deleted, created_by, branches, line_count, product_keys, diff_count, ...order } = doc;
  return NextResponse.json({ success: true, order: { id: ref.id, ...order } });
}
