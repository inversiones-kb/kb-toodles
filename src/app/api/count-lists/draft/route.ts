import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// The one "pedir por enlace" list being put together, shared by every admin (server only). Each product is
// its own map key, so two people adding at once don't overwrite each other.

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const draftDoc = () => adminDb!.collection("count_list_drafts").doc("current");

const link = z.object({ code: z.string().max(20), name: z.string().max(200) });
const item = z.object({
  name: z.string().max(200),
  group: z.string().max(60),
  links: z.object({ "la-fria": link.optional(), colon: link.optional() }),
  section: z.string().max(200),
  added: z.string().max(30),
});
const key = z.string().regex(/^(la-fria|colon):.{1,20}$/);
const schema = z.object({ add: z.record(key, item).optional(), remove: z.array(key).max(500).optional() });

// GET /api/count-lists/draft
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  return NextResponse.json({ success: true, items: (await draftDoc().get()).data()?.items ?? {} });
}

// PATCH /api/count-lists/draft {add?: {key: item}, remove?: [key]}
export async function PATCH(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const items = Object.fromEntries([
    ...Object.entries(parsed.data.add ?? {}),
    ...(parsed.data.remove ?? []).map((k) => [k, FieldValue.delete()]),
  ]);
  // An empty map here would replace the whole list.
  if (Object.keys(items).length) await draftDoc().set({ items }, { merge: true });
  return NextResponse.json({ success: true });
}
