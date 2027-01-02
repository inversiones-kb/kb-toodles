import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { spread, type Debt } from "@/utils/debts";
import { supplierKey } from "@/utils/orders.utils";
import { creditorPaymentSchema } from "@/validations/debt.validations";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST /api/debts/pay — one payment to a creditor, handed out to their debts in that currency, oldest first, in one
// transaction. Each debt gets its own payment, so one can be removed like any other.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = creditorPaymentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Revisa los datos", 400);
  const { creditor, currency, amount, date, note, photo } = parsed.data;
  const paid = parsed.data.paid && parsed.data.paid.currency !== currency ? parsed.data.paid : null;
  const col = adminDb.collection("debts");
  const done = await adminDb.runTransaction(async (tx) => {
    // The whole collection, filtered here: the name is matched however it was typed, and there are few.
    const debts = (await tx.get(col)).docs
      .filter((d) => !d.data().is_deleted)
      .map((d) => ({ ...d.data(), id: d.id }) as Debt)
      .filter((d) => supplierKey(d.creditor) === supplierKey(creditor));
    const parts = spread(debts, currency, amount, paid?.amount ?? null);
    const at = new Date().toISOString();
    for (const part of parts ?? []) {
      const payment = { id: randomUUID(), amount: part.amount, paid: paid && { amount: part.handed!, currency: paid.currency }, date, note, ...(photo ? { photo } : {}), by: uid, at };
      tx.update(col.doc(part.debt.id), { payments: [...part.debt.payments, payment] });
    }
    return !!parts;
  });
  return done ? NextResponse.json({ success: true }) : fail("Es más de lo que se le debe", 409);
}
