import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { deactivateUserOf } from "@/lib/cashier-user";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { caracasDay } from "@/utils/checkout.utils";

export const dynamic = "force-dynamic";

const body = z.object({
  employee_id: z.string().min(1),
  /** Last day of the contract, YYYY-MM-DD (Caracas). */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(1).max(300),
});

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST — the store administrator (or the app admin) marks that someone's contract ended, with the last day and the reason. Status, date and reason, and their own cashier user stops working.
// Their pay at leaving is settled by the app admin (Quincena); nothing about pay is read or written here.
export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Revisa los datos.", 400);
  const d = parsed.data;

  const ref = adminDb.collection("employees").doc(d.employee_id);
  const e = (await ref.get()).data();
  if (!e || e.is_deleted) return fail("No se encontró a la persona.", 404);
  if (!mayUseBranch(staff, String(e.branch))) return fail("No autorizado", 403);
  if (e.status === "TERMINATED") return fail("Esa persona ya tiene el contrato terminado.", 409);
  if (d.day > caracasDay(new Date())) return fail("El último día no puede ser futuro.", 400);

  // Noon Caracas of that day, so the Caracas calendar day is the chosen one.
  await ref.update({ status: "TERMINATED", terminated_at: new Date(`${d.day}T12:00:00-04:00`), termination_reason: d.reason, terminated_by: staff.uid, updated_at: new Date() });
  await deactivateUserOf(ref.id);
  return NextResponse.json({ success: true });
}
