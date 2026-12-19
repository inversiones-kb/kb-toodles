import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { CountList, countListRef } from "@/lib/count-lists";
import { createOrder, ORDERS_COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { countOrderLines, MAX_NAME } from "@/utils/count-list";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST /api/count-lists/:token/order — a draft order with the filled quantities, admins only.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const ref = countListRef((await params).token);
  const list = (await ref.get()).data() as CountList | undefined;
  if (!list || list.is_deleted) return fail("Lista no encontrada", 404);
  if (list.order_id) return NextResponse.json({ success: true, id: list.order_id });
  const lines = countOrderLines(list.items, list.qty, list.unit, randomUUID, list.units, list.pieces);
  if (!lines.length) return fail("La lista no tiene cantidades", 400);
  const order = adminDb.collection(ORDERS_COLLECTION).doc();
  await createOrder(order, uid, { ref: list.title.slice(0, MAX_NAME), supplier: "", status: "DRAFT", lines });
  await ref.update({ order_id: order.id });
  return NextResponse.json({ success: true, id: order.id });
}
