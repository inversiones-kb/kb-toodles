import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { SNOOZE_DAYS } from "@/utils/suggestions";

export const dynamic = "force-dynamic";

// "Ahora no" on the suggestions: one document per branch, {items: {code: until (ms)}}, shared by her
// computer and phone.
const COLLECTION = "order_snooze";
const branch = z.enum(BUSINESS_BRANCHES);
const body = z.object({ branch, codes: z.array(z.string().regex(/^\d{6}$/)).min(1).max(200), undo: z.boolean().optional() });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

const alive = (items: Record<string, number>) => Object.fromEntries(Object.entries(items).filter(([, until]) => until > Date.now()));

// GET ?branch= — codes snoozed right now.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const b = branch.safeParse(new URL(request.url).searchParams.get("branch"));
  if (!b.success) return fail("Sucursal inválida", 400);
  const items = (await adminDb.collection(COLLECTION).doc(b.data).get()).data()?.items ?? {};
  return NextResponse.json({ success: true, codes: Object.keys(alive(items)) });
}

// PUT { branch, codes, undo? } — hides those products from the suggestions for SNOOZE_DAYS (or brings them back).
export async function PUT(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch: b, codes, undo } = parsed.data;
  const ref = adminDb.collection(COLLECTION).doc(b);
  const items = alive((await ref.get()).data()?.items ?? {});
  const until = Date.now() + SNOOZE_DAYS * 864e5;
  for (const code of codes) {
    if (undo) delete items[code];
    else items[code] = until;
  }
  await ref.set({ items });
  return NextResponse.json({ success: true });
}
