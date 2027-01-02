import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { balanceOf, type Debt } from "@/utils/debts";
import { debtActionSchema } from "@/validations/debt.validations";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// PATCH /api/debts/:id {action: "unpay" | "edit" | "delete"} — corrections, one at a time, in a transaction. Paying is
// /api/debts/pay. Delete is soft, like the rest of the app.
export async function PATCH(request: Request, { params }: Ctx) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = debtActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Revisa los datos", 400);
  const body = parsed.data;
  const ref = adminDb.collection("debts").doc((await params).id);
  const error = await adminDb.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || data.is_deleted) return "Esta deuda ya no existe";
    const debt = data as Debt;
    if (body.action === "unpay") {
      // Kept in `removed`: a deleted payment is still something that was written once.
      const gone = debt.payments.find((p) => p.id === body.payment_id);
      if (!gone) return "Ese abono ya no existe";
      tx.update(ref, { payments: debt.payments.filter((p) => p !== gone), removed: [...(data.removed ?? []), { ...gone, removed_by: uid, removed_at: new Date().toISOString() }] });
    } else if (body.action === "edit") {
      if (debt.payments.length && body.debt.currency !== debt.currency) return "Ya tiene abonos: no se puede cambiar la moneda";
      if (balanceOf({ amount: body.debt.amount, payments: debt.payments }) < 0) return "El monto es menor que lo ya abonado";
      const { creditor, concept, amount, currency, date, due } = body.debt;
      tx.update(ref, { creditor, concept, amount, currency, date, due });
    } else {
      tx.update(ref, { is_deleted: true, deleted_by: uid, deleted_at: new Date().toISOString() });
    }
    return null;
  });
  return error ? fail(error, 409) : NextResponse.json({ success: true });
}
