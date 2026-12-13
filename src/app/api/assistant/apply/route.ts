import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { createOrder, newDraft, ORDERS_COLLECTION, saveOrder } from "@/lib/orders-db";
import { reserveCode } from "@/lib/reserved-codes";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { applyChanges } from "@/utils/order-changes";
import { orderBodySchema } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";

const id = z.string().min(1).max(60);
const body = z.object({
  proposalId: z.string().uuid(),
  orderId: id.regex(/^[\w-]+$/).nullable(),
  supplier: z.string().max(100).optional(),
  changes: z
    .array(
      z.discriminatedUnion("action", [
        z.object({
          action: z.literal("set"),
          lineId: id,
          branch: z.enum(BUSINESS_BRANCHES),
          code: z.string().max(20).optional(),
          name: z.string().max(200),
          group: z.string().max(60),
          qty: z.number().positive().max(1_000_000).optional(),
          unit: z.string().max(20),
          piecesPerUnit: z.number().positive().max(1_000_000).nullable().optional(),
          cost: z.number().nonnegative().max(1e12).nullable().optional(),
          newProduct: z.boolean().optional(),
        }),
        z.object({ action: z.literal("remove"), lineId: id, branch: z.enum(BUSINESS_BRANCHES).optional() }),
      ]),
    )
    .max(80),
});
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST — she confirmed a change the assistant prepared. Only drafts. A new order takes the proposal's id,
// so tapping twice never makes two.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Cambio inválido", 400);
  const { proposalId, orderId, supplier, changes } = parsed.data;

  // Products not in ADN yet: their codes are taken here, so no other new product gets them.
  for (const c of changes) {
    if (c.action === "set" && c.newProduct && c.code && !(await reserveCode(c.branch, c.code, c.name, proposalId))) {
      return fail(`El código ${c.code} ya se reservó para otro producto: pídelo de nuevo para que se asigne otro.`, 409);
    }
  }

  const ref = adminDb.collection(ORDERS_COLLECTION).doc(orderId ?? proposalId);
  const stored = (await ref.get()).data();
  if (orderId && (!stored || stored.is_deleted)) return fail("Ese pedido ya no existe.", 404);
  if (stored && stored.status !== "DRAFT") return fail("Ese pedido ya no es un borrador: cámbialo en Pedidos.", 409);

  const current = stored ?? newDraft(uid);
  const order = orderBodySchema.safeParse({
    ref: current.ref,
    supplier: supplier ?? current.supplier,
    status: "DRAFT",
    lines: applyChanges(current.lines, changes),
  });
  if (!order.success) return fail("El pedido quedaría con datos inválidos.", 400);
  if (stored) await saveOrder(ref, stored, order.data);
  else await createOrder(ref, uid, order.data);
  return NextResponse.json({ success: true, orderId: ref.id });
}
