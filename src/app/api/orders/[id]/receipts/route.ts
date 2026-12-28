import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { arrivalsOfOrders, trackedOrders } from "@/lib/order-receipts";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/orders/:id/receipts?branch= — per product of the order, what ADN's reception notes registered since it was sent.
// With `branch`, only that store's server is asked: one store being down does not block the other.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const id = (await params).id;
  const data = (await adminDb.collection(ORDERS_COLLECTION).doc(id).get()).data();
  if (!data || data.is_deleted) return NextResponse.json({ success: false, message: "Pedido no encontrado" }, { status: 404 });
  try {
    // Earlier orders with the same products take their share of each delivery first.
    const others = (await trackedOrders(true)).filter((o) => o.id !== id);
    const asked = new URL(request.url).searchParams.get("branch");
    const only = BUSINESS_BRANCHES.filter((b) => b === asked);
    const arrivals = await arrivalsOfOrders([...others, { id, ...data } as PurchaseOrder], only.length ? only : BUSINESS_BRANCHES);
    return NextResponse.json({ success: true, arrivals: arrivals.get(id) ?? [] });
  } catch (error) {
    console.error("Receipts failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
