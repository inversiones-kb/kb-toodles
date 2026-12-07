import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { arrivalsOfOrders, trackedOrders } from "@/lib/order-receipts";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type InTransit = {
  /** Pieces still expected from sent orders (not arrived yet). */
  way: number;
  /** Pieces in the warehouse (order received or rectified) that ADN hasn't registered yet. */
  deposit: number;
  /** Some order has no way to turn its quantity into pieces: it is "pedido" but not countable. */
  unknown: boolean;
  orders: { id: string; ref: string; supplier: string }[];
};

// GET /api/orders/in-transit?branch= — by product code, what orders still have pending in ADN: ordered
// pieces (or what arrived, once received) minus what ADN's reception notes registered since the order was sent.
// Once ADN has them, the product has no modifier: it is plain stock.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const orders = await trackedOrders();
    const items: Record<string, InTransit> = {};
    const arrivals = await arrivalsOfOrders(orders);
    for (const o of orders) {
      for (const a of (arrivals.get(o.id) ?? []).filter((x) => x.branch === branch)) {
        const item = (items[a.code] ??= { way: 0, deposit: 0, unknown: false, orders: [] });
        let counts = false;
        if (a.ordered !== null) {
          const left = Math.max(0, a.ordered - a.received);
          if (left > 0) {
            item[o.status === "SENT" ? "way" : "deposit"] += left;
            counts = true;
          }
        } else if (a.received === 0 && a.qty > 0) {
          item.unknown = true;
          counts = true;
        }
        if (counts && !item.orders.some((x) => x.id === o.id)) item.orders.push({ id: o.id, ref: o.ref, supplier: o.supplier });
      }
    }
    for (const [code, t] of Object.entries(items)) if (!t.way && !t.deposit && !t.unknown) delete items[code];
    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error("In-transit failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
