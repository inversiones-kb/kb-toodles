import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { INVOICES_COLLECTION, photoUrl } from "@/lib/invoice-imports";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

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
  // Codes each ADN created since the first invoice: a row may already be linked to a product made for it.
  // A store that does not answer is left out (the screen then does not say «ya existía»).
  const since = snap.docs.map((d) => String(d.data().created_at ?? "").slice(0, 10)).filter(Boolean).sort()[0];
  const created: Record<string, string[]> = {};
  if (since) {
    await Promise.all(
      BUSINESS_BRANCHES.map(async (b) => {
        const rows = await adnQuery(b, "SELECT PDT_CODIGO AS code FROM adn_productos WHERE PDT_FCREACION >= ?", [since]).catch(() => null);
        if (rows) created[b] = rows.map((r) => String(r.code).trim());
      }),
    );
  }
  return NextResponse.json({ success: true, invoices, created });
}
