import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adminUidOf } from "@/lib/require-admin";
import { SHIFTS } from "@/types/employee.types";
import { effectiveSalary, type PayShift } from "@/utils/payroll";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// GET — everyone on the payroll (salary, note), including the ones who registered themselves and wait for approval.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const snap = await adminDb.collection("employees").where("is_deleted", "==", false).get();
  const employees = snap.docs
    .map((d) => {
      const e = d.data();
      return {
        id: d.id,
        name: String(e.name ?? ""),
        last_name: String(e.last_name ?? ""),
        role: e.role ?? "VENDOR",
        shift: e.shift ?? "FULL",
        branch: e.branch,
        status: e.status ?? "ACTIVE",
        in_payroll: e.in_payroll !== false,
        salary: Number(e.salary) || 0,
        effective: effectiveSalary(e.salary, (e.shift ?? "FULL") as PayShift),
        shift_salaries: { MORNING: Number(e.shift_salaries?.MORNING) || 0, AFTERNOON: Number(e.shift_salaries?.AFTERNOON) || 0, FULL: Number(e.shift_salaries?.FULL) || 0 },
        salary_note: String(e.salary_note ?? ""),
        phone: String(e.phone ?? ""),
        doc: e.doc_number ? `${e.doc_type ?? "V"}${e.doc_number}` : "",
      };
    })
    .filter((e) => e.status !== "TERMINATED" && e.in_payroll)
    .sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ success: true, employees });
}

const body = z.object({
  id: z.string().min(1).max(60).regex(/^[\w-]+$/),
  salary: z.number().min(0).max(1e9).optional(),
  salary_note: z.string().max(200).optional(),
  /** Own monthly salary when they work a shift other than their usual one on an exceptional day; 0 = the base of that shift. */
  shift_salaries: z.object({ MORNING: z.number().min(0).max(1e9), AFTERNOON: z.number().min(0).max(1e9), FULL: z.number().min(0).max(1e9) }).partial().optional(),
  shift: z.enum(SHIFTS).optional(),
  /** Approving someone who registered themselves. */
  approve: z.boolean().optional(),
});

// PUT — change what the payroll uses of one employee. A salary of 0 means the base of their shift.
export async function PUT(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { id, approve, ...fields } = parsed.data;
  const ref = adminDb.collection("employees").doc(id);
  const current = (await ref.get()).data();
  if (!current || current.is_deleted) return fail("Ese empleado ya no existe.", 404);
  await ref.update({ ...fields, ...(approve ? { status: "ACTIVE" } : {}), updated_at: new Date() });
  return NextResponse.json({ success: true });
}
