import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// What happens to a person that is not their attendance: an incident or a praise (only a note), a bonus (adds to the quincena) or a
// deduction (takes from it). Admin only.
const body = z.object({
  employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/),
  branch: z.enum(BUSINESS_BRANCHES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(["INCIDENT", "PRAISE", "BONUS", "DEDUCTION"]),
  amount: z.number().min(0).max(1e9).optional(),
  note: z.string().trim().min(1).max(300),
});

export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const e = parsed.data;
  if (!mayUseBranch(staff, e.branch)) return fail("No autorizado", 403);
  if ((e.type === "BONUS" || e.type === "DEDUCTION") && !e.amount) return fail("Pon el monto.", 400);
  const person = (await adminDb.collection("employees").doc(e.employee_id).get()).data();
  if (!person || person.is_deleted || person.branch !== e.branch) return fail("Ese empleado ya no existe.", 404);
  const ref = await adminDb.collection("payroll_events").add({ ...e, amount: e.amount ?? 0, created_at: new Date().toISOString() });
  return NextResponse.json({ success: true, id: ref.id });
}

// DELETE ?id= — takes an entry off (a wrong note or amount).
export async function DELETE(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[\w-]{1,60}$/.test(id)) return fail("Datos inválidos", 400);
  const ref = adminDb.collection("payroll_events").doc(id);
  const found = (await ref.get()).data();
  if (!found || !mayUseBranch(staff, found.branch)) return fail("No autorizado", 403);
  await ref.delete();
  return NextResponse.json({ success: true });
}
