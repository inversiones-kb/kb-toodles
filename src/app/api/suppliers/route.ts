import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { liveDebts } from "@/lib/debts";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { supplierKey, uniqueSuppliers } from "@/utils/orders.utils";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const schema = z.object({ name: z.string().trim().min(2).max(100) });
const providersNamed = async () =>
  (await adminDb!.collection("providers").get()).docs.filter((d) => !d.data().is_deleted);

// GET /api/suppliers — names to suggest: the Proveedores list plus those already written on orders.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const [providers, orders, debts] = await Promise.all([providersNamed(), adminDb.collection(ORDERS_COLLECTION).select("supplier", "is_deleted").get(), liveDebts()]);
  const names = uniqueSuppliers([
    // Accounts first, so the same one keeps the same spelling.
    ...debts.map((d) => d.creditor),
    ...providers.map((d) => String(d.data().name ?? "")),
    ...orders.docs.filter((d) => !d.data().is_deleted).map((d) => String(d.data().supplier ?? "")),
  ]);
  return NextResponse.json({ success: true, names });
}

// POST /api/suppliers {name} — adds it to Proveedores unless it is already there, however it was typed.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !supplierKey(parsed.data.name)) return fail("Nombre inválido", 400);
  const key = supplierKey(parsed.data.name);
  if (!(await providersNamed()).some((d) => supplierKey(String(d.data().name ?? "")) === key)) {
    // Country and type are required by that screen; these are defaults she can correct there.
    await adminDb.collection("providers").add({ name: parsed.data.name, country: "VE", type: "STORE", created_at: new Date(), is_deleted: false });
  }
  return NextResponse.json({ success: true });
}
