import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION as COLLECTION, rememberOrder } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { branchesOf, diffCount, productKeys } from "@/utils/orders.utils";
import { orderBodySchema } from "@/validations/purchase-order.validations";


export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

async function load(request: Request, { params }: Ctx) {
  if (!(await adminUidOf(request)) || !adminDb) return { error: fail("No autorizado", 401) };
  const ref = adminDb.collection(COLLECTION).doc((await params).id);
  const snap = await ref.get();
  const data = snap.data();
  if (!data || data.is_deleted) return { error: fail("Pedido no encontrado", 404) };
  return { ref, data, id: ref.id };
}

// GET /api/orders/:id
export async function GET(request: Request, ctx: Ctx) {
  const r = await load(request, ctx);
  if ("error" in r) return r.error;
  const { is_deleted, created_by, branches, line_count, product_keys, diff_count, ...order } = r.data;
  return NextResponse.json({ success: true, order: { id: r.id, ...order } });
}

// PUT /api/orders/:id — saves the editor's whole state (a single editor: last write wins).
export async function PUT(request: Request, ctx: Ctx) {
  const r = await load(request, ctx);
  if ("error" in r) return r.error;
  const parsed = orderBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos del pedido inválidos", 400);
  const body = parsed.data;
  const now = new Date().toISOString();
  const arrived = body.status === "RECEIVED" || body.status === "RECTIFIED";
  await r.ref.update({
    ...body,
    received_by: body.received_by ?? "",
    rectified_by: body.rectified_by ?? "",
    diff_count: arrived ? diffCount(body.lines) : 0,
    branches: branchesOf(body.lines),
    line_count: body.lines.length,
    product_keys: productKeys(body.lines),
    updated_at: now,
    sent_at: body.status === "DRAFT" ? null : (r.data.sent_at ?? now),
    received_at: arrived ? (r.data.received_at ?? now) : null,
    rectified_at: body.status === "RECTIFIED" ? (r.data.rectified_at ?? now) : null,
  });
  // Sending is the moment the order's details become worth remembering. A failure here must not
  // lose the save above: the order is already stored, the memory is only a convenience.
  if (body.status === "SENT" && r.data.status === "DRAFT" && adminDb) {
    await rememberOrder(adminDb, body).catch((e) => console.error("rememberOrder falló", e));
  }
  return NextResponse.json({ success: true });
}

// DELETE /api/orders/:id — soft delete, like the rest of the app.
export async function DELETE(request: Request, ctx: Ctx) {
  const r = await load(request, ctx);
  if ("error" in r) return r.error;
  await r.ref.update({ is_deleted: true, deleted_at: new Date().toISOString() });
  return NextResponse.json({ success: true });
}
