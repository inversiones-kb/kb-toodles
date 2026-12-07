import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { isPushEndpoint } from "@/lib/web-push";

export const dynamic = "force-dynamic";

const COLLECTION = "push_subscriptions";
const idOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// GET — the public VAPID key the browser subscribes with.
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  return NextResponse.json({ success: true, key: process.env.VAPID_PUBLIC_KEY ?? null });
}

// PUT { endpoint, keys } — this device wants the notifications. DELETE the same to stop.
export async function PUT(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const { endpoint, keys } = (await request.json().catch(() => ({}))) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  // The browser's public key (65 bytes) and secret (16 bytes), base64url: the text is encrypted with them.
  if (!/^[\w-]{87}$/.test(keys?.p256dh ?? "") || !/^[\w-]{22}$/.test(keys?.auth ?? "")) return fail("Suscripción inválida", 400);
  if (!endpoint || endpoint.length > 1000 || !isPushEndpoint(endpoint)) return fail("Suscripción inválida", 400);
  await adminDb.collection(COLLECTION).doc(idOf(endpoint)).set({ endpoint, keys: { p256dh: keys!.p256dh, auth: keys!.auth }, uid, at: new Date().toISOString() });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const { endpoint } = (await request.json().catch(() => ({}))) as { endpoint?: string };
  if (!endpoint) return fail("Suscripción inválida", 400);
  await adminDb.collection(COLLECTION).doc(idOf(endpoint)).delete();
  return NextResponse.json({ success: true });
}
