import { NextResponse } from "next/server";
import { getStorage } from "firebase-admin/storage";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";

// GET /api/orders/:id/photos — one-hour links to the warehouse photos of an order: { lineId: { branch: url } }.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const data = (await adminDb.collection(ORDERS_COLLECTION).doc((await params).id).get()).data() as PurchaseOrder | undefined;
  if (!data) return NextResponse.json({ success: false, message: "Pedido no encontrado" }, { status: 404 });
  const bucket = getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);
  const photos: Record<string, Record<string, string>> = {};
  await Promise.all(
    data.lines.flatMap((l) =>
      Object.entries(l.photo ?? {}).map(async ([b, path]) => {
        const [url] = await bucket.file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 });
        (photos[l.id] ??= {})[b] = url;
      }),
    ),
  );
  return NextResponse.json({ success: true, photos });
}
