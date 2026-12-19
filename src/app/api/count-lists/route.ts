import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { COUNT_LIST_DAYS, COUNT_LISTS, CountList, countListRef } from "@/lib/count-lists";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { MAX_COUNT_ITEMS } from "@/utils/count-list";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const perBranch = <T extends z.ZodTypeAny>(schema: T) =>
  z.object(Object.fromEntries(BUSINESS_BRANCHES.map((b) => [b, schema.optional()])) as Record<(typeof BUSINESS_BRANCHES)[number], z.ZodOptional<T>>);
const schema = z.object({
  title: z.string().min(1).max(100),
  unit: z.string().min(1).max(20),
  items: z
    .array(
      z.object({
        id: z.string().max(10),
        name: z.string().max(200),
        group: z.string().max(60),
        links: perBranch(z.object({ code: z.string().max(20), name: z.string().max(200) })),
        stock: perBranch(z.number()),
        pace: perBranch(z.number()),
        packs: z.record(z.string().max(20), z.number().positive().max(1_000_000)).optional(),
        section: z.string().max(200).optional(),
      }),
    )
    .min(1)
    .max(MAX_COUNT_ITEMS),
});

// GET /api/count-lists — every list, newest first, admins only.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const snap = await adminDb.collection(COUNT_LISTS).get();
  const lists = snap.docs
    .map((d) => ({ token: d.id, ...(d.data() as CountList) }))
    .filter((l) => !l.is_deleted)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ token, title, unit, items, qty, expires_at, submitted_at, order_id, created_at }) => ({
      token, title, unit, expires_at, submitted_at, order_id, created_at, total: items.length, filled: Object.keys(qty).length,
    }));
  return NextResponse.json({ success: true, lists });
}

// POST /api/count-lists — a new list; its id is the unguessable key of the public link.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos de la lista inválidos", 400);
  const token = randomUUID().replaceAll("-", "");
  const now = Date.now();
  const list: CountList = {
    ...parsed.data,
    qty: {},
    created_at: new Date(now).toISOString(),
    created_by: uid,
    expires_at: new Date(now + COUNT_LIST_DAYS * 86_400_000).toISOString(),
    submitted_at: null,
    order_id: null,
    is_deleted: false,
  };
  await countListRef(token).create(list);
  return NextResponse.json({ success: true, token });
}
