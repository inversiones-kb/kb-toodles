import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { StockOverride } from "@/types/stockOverride.types";

export const dynamic = "force-dynamic";

const COLLECTION = "stock_overrides";
const idOf = (branch: string, code: string) => `${branch}:${code}`;

const branch = z.enum(BUSINESS_BRANCHES);
const code = z.string().regex(/^\d{6}$/);
const putBody = z
  .object({ branch, code, name: z.string().max(120), exclude: z.boolean().optional(), min: z.number().int().min(0).max(100000).optional() })
  .refine((b) => b.exclude === true || b.min !== undefined, "Falta excluir o un mínimo");

async function guard(request: Request) {
  const uid = await adminUidOf(request);
  return uid && adminDb ? { uid, db: adminDb } : null;
}
const denied = () => NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });

// GET /api/stock-overrides?branch= — the branch's exceptions, by product code.
export async function GET(request: Request) {
  const g = await guard(request);
  if (!g) return denied();
  const parsed = branch.safeParse(new URL(request.url).searchParams.get("branch"));
  if (!parsed.success) return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  const snap = await g.db.collection(COLLECTION).where("branch", "==", parsed.data).get();
  const overrides: Record<string, StockOverride> = {};
  for (const d of snap.docs) overrides[d.data().code] = d.data() as StockOverride;
  return NextResponse.json({ success: true, overrides });
}

// PUT { branch, code, name, exclude? | min? } — saves (replaces) the product's exception.
export async function PUT(request: Request) {
  const g = await guard(request);
  if (!g) return denied();
  const body = putBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  const { branch: b, code: c, name, exclude, min } = body.data;
  const override: StockOverride = { branch: b, code: c, name, by: g.uid, at: new Date().toISOString(), ...(exclude ? { exclude: true } : { min }) };
  await g.db.collection(COLLECTION).doc(idOf(b, c)).set(override);
  return NextResponse.json({ success: true, override });
}

// DELETE /api/stock-overrides?branch=&code= — back to the rules for that product.
export async function DELETE(request: Request) {
  const g = await guard(request);
  if (!g) return denied();
  const q = new URL(request.url).searchParams;
  const b = branch.safeParse(q.get("branch"));
  const c = code.safeParse(q.get("code"));
  if (!b.success || !c.success) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  await g.db.collection(COLLECTION).doc(idOf(b.data, c.data)).delete();
  return NextResponse.json({ success: true });
}
