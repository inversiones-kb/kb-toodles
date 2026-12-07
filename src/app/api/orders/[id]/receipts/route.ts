import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { arrivalsOfOrders } from "@/lib/order-receipts";
import { adminUidOf } from "@/lib/require-admin";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/orders/:id/receipts — per product of the order, what ADN's reception notes registered since it was sent.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const id = (await params).id;
  const data = (await adminDb.collection(ORDERS_COLLECTION).doc(id).get()).data();
  if (!data || data.is_deleted) return NextResponse.json({ success: false, message: "Pedido no encontrado" }, { status: 404 });
  try {
    // Earlier sent orders with the same products take their share of each delivery first.
    const sent = await adminDb.collection(ORDERS_COLLECTION).where("status", "==", "SENT").get();
    const orders = sent.docs.filter((d) => !d.data().is_deleted && d.id !== id).map((d) => ({ id: d.id, ...d.data() }) as PurchaseOrder);
    const arrivals = await arrivalsOfOrders([...orders, { id, ...data } as PurchaseOrder]);
    return NextResponse.json({ success: true, arrivals: arrivals.get(id) ?? [] });
  } catch (error) {
    console.error("Receipts failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
