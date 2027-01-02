import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { debtsCol, liveDebts, scannedInvoices } from "@/lib/debts";
import { photoUrl } from "@/lib/invoice-imports";
import { adminUidOf } from "@/lib/require-admin";
import { concepts, recentCreditors } from "@/utils/debts";
import { debtSchema } from "@/validations/debt.validations";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const url = (path?: string) => (path ? photoUrl(path).catch(() => "") : Promise.resolve(""));

// GET /api/debts[?order=<id> | ?quick=1] — every debt; with an order, only its own plus its scanned invoices; with
// `quick`, the form's one-tap values.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const query = new URL(request.url).searchParams;
  if (query.get("quick")) {
    const all = await liveDebts();
    return NextResponse.json({ success: true, concepts: concepts(all), creditors: recentCreditors(all) });
  }
  const order = query.get("order") ?? undefined;
  const debts = await Promise.all(
    (await liveDebts(order)).map(async (d) => ({
      ...d,
      photo_url: await url(d.photo),
      payments: await Promise.all(d.payments.map(async (p) => ({ ...p, photo_url: await url(p.photo) }))),
    })),
  );
  debts.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return NextResponse.json({ success: true, debts, ...(order ? { invoices: await scannedInvoices(order) } : {}) });
}

// POST /api/debts
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = debtSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Revisa los datos de la deuda", 400);
  const { cash, photo, key, ...debt } = parsed.data;
  // One debt per order and store, whichever screen or card it comes from.
  if (debt.order_id && debt.branch && (await liveDebts(debt.order_id)).some((d) => d.branch === debt.branch && d.id !== key)) return fail("Esa factura ya está anotada", 409);
  const at = new Date().toISOString();
  const payments = cash ? [{ id: randomUUID(), amount: debt.amount, paid: null, date: debt.date, note: "De contado", by: uid, at }] : [];
  await (key ? debtsCol().doc(key) : debtsCol().doc()).set({ ...debt, ...(photo ? { photo } : {}), payments, created_at: at, created_by: uid });
  return NextResponse.json({ success: true });
}
