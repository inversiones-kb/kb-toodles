import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { INVOICES_COLLECTION, photoUrl } from "@/lib/invoice-imports";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

// GET /api/invoice-imports — every invoice read from a photo, each with a one-hour link to its photo.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const snap = await adminDb.collection(INVOICES_COLLECTION).get();
  const invoices = await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data();
      return { id: d.id, ...data, photo_url: await photoUrl(data.photo_path).catch(() => null) };
    }),
  );
  invoices.sort((a, b) => String((a as { archivo?: string }).archivo).localeCompare(String((b as { archivo?: string }).archivo)));
  return NextResponse.json({ success: true, invoices });
}
