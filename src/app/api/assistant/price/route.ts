import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { applyPrice, applyPrices, PriceError, undoPrice } from "@/lib/price-change";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const proposalId = z.string().uuid();
const body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("apply"),
    proposalId,
    price: z.number().positive().max(10_000_000),
    // One product: at most its code in each store.
    targets: z
      .array(z.object({ branch: z.enum(BUSINESS_BRANCHES), code: z.string().regex(/^\d{6}$/), from: z.number().nonnegative() }))
      .min(1)
      .max(BUSINESS_BRANCHES.length)
      .refine((t) => new Set(t.map((x) => x.branch)).size === t.length, "Una tienda repetida"),
  }),
  // A received order's prices: one confirmation, a price per store product.
  z.object({
    action: z.literal("apply_batch"),
    proposalId,
    items: z
      .array(z.object({ branch: z.enum(BUSINESS_BRANCHES), code: z.string().regex(/^\d{6}$/), from: z.number().nonnegative(), price: z.number().positive().max(10_000_000) }))
      .min(1)
      .max(60),
  }),
  // Name and price typed by hand on an order's row.
  z.object({
    action: z.literal("edit"),
    proposalId,
    branch: z.enum(BUSINESS_BRANCHES),
    code: z.string().regex(/^\d{6}$/),
    from: z.number().nonnegative(),
    fromName: z.string(),
    price: z.number().positive().max(10_000_000),
    name: z.string().trim().min(1).max(80),
  }),
  z.object({ action: z.literal("undo"), proposalId }),
]);
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST — she confirmed (or took back) a price change the assistant prepared. Admins only; writes to ADN.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Cambio inválido", 400);
  const change = parsed.data;
  try {
    if (change.action === "undo") return NextResponse.json({ success: true, left: await undoPrice(uid, change.proposalId) });
    if (change.action === "apply_batch") return NextResponse.json({ success: true, outcome: await applyPrices(uid, change.proposalId, change.items) });
    if (change.action === "edit") return NextResponse.json({ success: true, outcome: await applyPrices(uid, change.proposalId, [change]) });
    return NextResponse.json({ success: true, outcome: await applyPrice(uid, change.proposalId, change.price, change.targets) });
  } catch (error) {
    if (error instanceof PriceError) return fail(error.message, 409);
    console.error("Price change failed", error);
    return fail("El servidor de la tienda no respondió. No des el cambio por hecho: pregunta el precio para confirmar.", 502);
  }
}
