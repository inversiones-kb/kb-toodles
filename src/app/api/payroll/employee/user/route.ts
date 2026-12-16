import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { createCashierUser } from "@/lib/cashier-user";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

const body = z.object({ employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/) });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST — the store administrator gives a cashier login to someone on her payroll, so every employee charges with their own user.
// Only for an employee of her own store (the app admin: any store); the rules of who may have one are in `createCashierUser`.
export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const e = (await adminDb.collection("employees").doc(parsed.data.employee_id).get()).data();
  if (!e || e.is_deleted) return fail("Ese empleado ya no existe.", 404);
  if (!mayUseBranch(staff, e.branch)) return fail("No autorizado", 403);
  const r = await createCashierUser(parsed.data.employee_id, staff.uid);
  return r.ok ? NextResponse.json({ success: true }) : fail(r.message, r.status);
}
