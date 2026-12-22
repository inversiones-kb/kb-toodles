import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { INVOICES_COLLECTION } from "@/lib/invoice-imports";
import { createOrder, ORDERS_COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { type InvoiceImport, orderLinesOf, supplierGroup } from "@/utils/invoice-import";

export const dynamic = "force-dynamic";

const body = z.object({ supplier: z.string().min(1).max(100), group: z.string().min(1).max(200), rate: z.number().positive().max(100000).nullable() });

// POST /api/invoice-imports/order {supplier, group, rate?} — ONE order (received) with all of that supplier's invoices, both stores in each line.
// `rate` is COP per USD: with it the cost is saved in pesos, without it the dollars stay in each line's note.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  const { supplier, group, rate } = parsed.data;

  const snap = await adminDb.collection(INVOICES_COLLECTION).get();
  const mine = snap.docs.map((d) => ({ ...(d.data() as Omit<InvoiceImport, "id">), id: d.id })).filter((i) => supplierGroup(i.proveedor) === group);
  if (!mine.length) return NextResponse.json({ success: false, message: "No hay facturas de ese proveedor" }, { status: 404 });
  const withOrder = mine.find((i) => i.order_id);
  if (withOrder) {
    const o = await adminDb.collection(ORDERS_COLLECTION).doc(withOrder.order_id!).get();
    if (o.exists && !o.data()?.is_deleted) return NextResponse.json({ success: false, message: "Ya hay un pedido de este proveedor. Bórralo para crearlo otra vez." }, { status: 409 });
  }
  if (mine.some((i) => !i.branch)) return NextResponse.json({ success: false, message: "Hay facturas sin tienda." }, { status: 400 });

  const lines = orderLinesOf(mine, rate, randomUUID);
  if (!lines.length) return NextResponse.json({ success: false, message: "Las facturas no tienen líneas con cantidad." }, { status: 400 });
  const ref = adminDb.collection(ORDERS_COLLECTION).doc();
  await createOrder(ref, uid, {
    ref: mine.map((i) => i.numero).filter(Boolean).join(", ").slice(0, 60),
    supplier,
    status: "SENT",
    received_by: "Facturas importadas",
    lines,
  });
  const batch = adminDb.batch();
  for (const i of mine) batch.update(adminDb.collection(INVOICES_COLLECTION).doc(i.id), { order_id: ref.id });
  await batch.commit();
  return NextResponse.json({ success: true, order_id: ref.id, lines: lines.length });
}
