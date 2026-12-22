import { NextResponse } from "next/server";
import { getStorage } from "firebase-admin/storage";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { factorOf, receptionEmployee, receptionLines } from "@/lib/reception";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { derive, isCounted, stageOf } from "@/utils/order-stage";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

const bodySchema = z.object({
  branch: z.string(),
  doc_number: z.coerce.number(),
  /** "get" reads the lines; "arrive" says the goods are in the warehouse; "save" stores the count (units by line id); "photo" stores the picture of one product. */
  action: z.enum(["get", "arrive", "save", "photo"]),
  done: z.boolean().optional(),
  counts: z.record(z.string(), z.number().nonnegative().max(1_000_000)).optional(),
  line_id: z.string().max(60).optional(),
  /** JPEG as a data URL, already reduced by the phone. */
  image: z.string().max(1_500_000).optional(),
});

const bucket = () => getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);

// POST /api/reception/:id — one store's side of an order, for the warehouse employee (identified by ID number, which links to payroll).
// They say the goods arrived, count them and photograph each product. The ordered amount is never sent: the count is blind.
export async function POST(request: Request, ctx: Ctx) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, doc_number, action, done, counts, line_id, image } = parsed.data;
  const me = await receptionEmployee(branch, doc_number);
  if (!me) return fail("No encontramos esa cédula en esta tienda.", 404);
  const ref = adminDb!.collection(ORDERS_COLLECTION).doc((await ctx.params).id);
  const data = (await ref.get()).data();
  if (!data || data.is_deleted) return fail("Pedido no encontrado", 404);
  const order = { id: ref.id, ...data } as PurchaseOrder;
  const b = branch as BusinessBranch;
  const stage = stageOf(order, b);

  if (action === "get") {
    return NextResponse.json({
      success: true,
      order: { ref: order.ref, supplier: order.supplier, stage, reception: order.reception?.[b] ?? null },
      lines: receptionLines(order, b),
    });
  }
  if (stage !== "SENT" && stage !== "ARRIVED" && stage !== "COUNTED") return fail("Este pedido ya fue revisado", 409);
  const now = new Date().toISOString();
  const arrival = { ...order.arrival, [b]: order.arrival?.[b] ?? { at: now, by: me.name, employee_id: me.id } };
  /** Saves what changed and keeps the order's status and stages in step. */
  const write = (fields: Partial<PurchaseOrder>) => {
    const next = { ...order, ...fields };
    return ref.update({ ...fields, ...derive(next), updated_at: now, ...(derive(next).status !== "SENT" ? { received_at: order.received_at ?? now } : {}) });
  };

  if (action === "arrive") {
    await write({ arrival });
    return NextResponse.json({ success: true });
  }

  if (action === "photo") {
    const line = order.lines.find((l) => l.id === line_id && (l.qty[b] ?? 0) > 0);
    const m = image?.match(/^data:image\/jpeg;base64,(.+)$/);
    if (!line || !m) return fail("Foto inválida", 400);
    const path = `reception/${b}/${order.id}/${line.id}.jpg`;
    await bucket().file(path).save(Buffer.from(m[1], "base64"), { contentType: "image/jpeg" });
    await write({ arrival, lines: order.lines.map((l) => (l.id === line.id ? { ...l, photo: { ...l.photo, [b]: path } } : l)) });
    return NextResponse.json({ success: true });
  }

  // A line asked to be counted again is cleared by counting it again. Counting is also proof the goods arrived.
  const lines = order.lines.map((l) => {
    const n = counts?.[l.id];
    if (n === undefined || !(l.qty[b] ?? 0)) return l;
    const f = factorOf(l);
    return { ...l, counted: { ...l.counted, [b]: f ? n / f : n }, recount: { ...l.recount, [b]: false } };
  });
  const mine = lines.filter((l) => (l.qty[b] ?? 0) > 0);
  if (done && mine.some((l) => !isCounted(l, b))) return fail("Faltan productos por contar", 400);
  if (done && mine.some((l) => !l.photo?.[b])) return fail("Falta la foto de algún producto", 400);
  const finished = (done ?? order.reception?.[b]?.done ?? false) && mine.every((l) => isCounted(l, b));
  await write({ arrival, lines, reception: { ...order.reception, [b]: { by: me.name, employee_id: me.id, at: now, done: finished } } });
  return NextResponse.json({ success: true });
}
