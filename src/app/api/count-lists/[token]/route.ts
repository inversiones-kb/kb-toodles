import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { CountList, countListRef, isCountListOpen } from "@/lib/count-lists";
import { adminUidOf } from "@/lib/require-admin";
import { cleanPieces, cleanQty, cleanUnits } from "@/utils/count-list";
import { UNIT_SUGGESTIONS } from "@/utils/orders.utils";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const schema = z.object({
  qty: z.record(z.string().max(10), z.record(z.string().max(20), z.number())),
  unit: z.enum(UNIT_SUGGESTIONS as [string, ...string[]]).optional(),
  units: z.record(z.string().max(10), z.string().max(20)).optional(),
  pieces: z.record(z.string().max(10), z.number()).optional(),
  submit: z.boolean().optional(),
});

async function refOf({ params }: Ctx) {
  const { token } = await params;
  return adminDb && /^[0-9a-f]{32}$/.test(token) ? countListRef(token) : null;
}

// GET /api/count-lists/:token — PUBLIC (the token is the key). A closed list shows nothing.
export async function GET(_: Request, ctx: Ctx) {
  const ref = await refOf(ctx);
  const list = (await ref?.get())?.data() as CountList | undefined;
  if (!list || list.is_deleted) return fail("Este enlace no existe", 404);
  if (!isCountListOpen(list)) return fail(list.submitted_at || list.order_id ? "Esta lista ya fue enviada" : "Este enlace venció", 410);
  const { title, unit, items, qty, units = {}, pieces = {} } = list;
  return NextResponse.json({ success: true, list: { title, unit, items, qty, units, pieces } });
}

// PUT /api/count-lists/:token — PUBLIC: only writes the quantities of an open list, and sends it.
export async function PUT(request: Request, ctx: Ctx) {
  const ref = await refOf(ctx);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!ref || !parsed.success) return fail("Datos inválidos", 400);
  const saved = await adminDb!.runTransaction(async (tx) => {
    const list = (await tx.get(ref)).data() as CountList | undefined;
    if (!list || list.is_deleted || !isCountListOpen(list)) return false;
    const { qty, unit, units = {}, pieces = {}, submit } = parsed.data;
    tx.update(ref, { qty: cleanQty(list.items, qty), units: cleanUnits(list.items, units), pieces: cleanPieces(list.items, pieces), ...(unit ? { unit } : {}), ...(submit ? { submitted_at: new Date().toISOString() } : {}) });
    return true;
  });
  return saved ? NextResponse.json({ success: true }) : fail("Esta lista ya está cerrada", 410);
}

// DELETE /api/count-lists/:token — admins only; the link stops working.
export async function DELETE(request: Request, ctx: Ctx) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const ref = await refOf(ctx);
  if (!ref) return fail("Lista no encontrada", 404);
  await ref.update({ is_deleted: true });
  return NextResponse.json({ success: true });
}
