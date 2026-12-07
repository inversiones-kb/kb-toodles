import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { arrivalsOfOrders } from "@/lib/order-receipts";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type InTransit = {
  /** Pieces still expected from every sent order (what ADN hasn't received yet). */
  units: number;
  /** Some order has no way to turn its quantity into pieces: it is "pedido" but not countable. */
  unknown: boolean;
  orders: { id: string; ref: string; supplier: string }[];
};

// GET /api/orders/in-transit?branch= — by product code, what sent orders still have on the way:
// ordered pieces minus what ADN's reception notes registered since the order was sent.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const snap = await adminDb.collection(ORDERS_COLLECTION).where("status", "==", "SENT").get();
    const orders = snap.docs.filter((d) => !d.data().is_deleted).map((d) => ({ id: d.id, ...d.data() }) as PurchaseOrder);
    const items: Record<string, InTransit> = {};
    const arrivals = await arrivalsOfOrders(orders);
    for (const o of orders) {
      for (const a of (arrivals.get(o.id) ?? []).filter((x) => x.branch === branch)) {
        const item = (items[a.code] ??= { units: 0, unknown: false, orders: [] });
        if (a.ordered !== null) item.units += Math.max(0, a.ordered - a.received);
        else if (a.received === 0) item.unknown = true;
        else continue; // arrived and not countable: nothing left to wait for
        if (!item.orders.some((x) => x.id === o.id)) item.orders.push({ id: o.id, ref: o.ref, supplier: o.supplier });
      }
    }
    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error("In-transit failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
