import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/config/firebase-admin";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { caracasDay } from "@/utils/checkout.utils";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// The store administrator notes what she sees: someone did something wrong or very well (incident / praise), deserves a bonus (suggestion), or seems to have a justified
// absence (suggestion). The app admin decides the pay from them. Bonuses and deductions themselves are the app admin's only.
// NOTE and PERMISSION are legacy kinds of a first version; they are only read.
const TYPES = ["INCIDENT", "PRAISE", "BONUS", "DEDUCTION", "ADVANCE", "NOTE", "PERMISSION", "BONUS_SUGGESTION", "JUSTIFICATION_SUGGESTION"] as const;
const ADMIN_ONLY = ["BONUS", "DEDUCTION", "ADVANCE"];

// What happens to a person that is not their attendance: an incident or a praise (only a note), a bonus (adds to the quincena) or a
// deduction (takes from it). Admin only.
const body = z.object({
  employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/),
  branch: z.enum(BUSINESS_BRANCHES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(TYPES),
  // Hour it happened (HH:mm), mostly for a suggestion of bonus: when, which day, who.
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  amount: z.number().min(0).max(1e9).optional(),
  note: z.string().trim().min(1).max(300),
});

const isAppAdmin = (staff: { role: string; extra: string[] }) => staff.role === "ADMIN" || staff.extra.includes("ADMIN");

// GET ?branch=&type= — the last reasons used for that type in the store (no repeats, ignoring accents and capitals), to suggest them when noting a new one.
export async function GET(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const q = z.object({ branch: z.enum(BUSINESS_BRANCHES), type: z.enum(TYPES) }).safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success || !mayUseBranch(staff, q.data.branch)) return fail("Datos inválidos", 400);
  if (ADMIN_ONLY.includes(q.data.type) && !isAppAdmin(staff)) return fail("No autorizado", 403);
  // One field only in the query (no composite index); the entries of a store are a few hundred.
  const docs = (await adminDb.collection("payroll_events").where("branch", "==", q.data.branch).get()).docs.map((d) => d.data()).filter((d) => d.type === q.data.type);
  docs.sort((a, b) => String(b.created_at ?? b.date).localeCompare(String(a.created_at ?? a.date)));
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const d of docs) {
    const key = String(d.note).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    notes.push(String(d.note));
    if (notes.length === 8) break;
  }
  return NextResponse.json({ success: true, notes });
}

export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const e = parsed.data;
  if (!mayUseBranch(staff, e.branch)) return fail("No autorizado", 403);
  // Money entries (bonuses, deductions) are the app admin's only, whatever the screen shows (owner decision 2026-12-15).
  if (ADMIN_ONLY.includes(e.type) && !isAppAdmin(staff)) return fail("Solo el administrador de la app anota bonos y descuentos.", 403);
  if ((e.type === "BONUS" || e.type === "DEDUCTION" || e.type === "ADVANCE") && !e.amount) return fail("Pon el monto.", 400);
  if (!isAppAdmin(staff) && e.date > caracasDay(new Date())) return fail("No puedes anotar un día que no ha llegado.", 400);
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
  if (ADMIN_ONLY.includes(found.type) && !isAppAdmin(staff)) return fail("Solo el administrador de la app quita bonos y descuentos.", 403);
  await ref.delete();
  return NextResponse.json({ success: true });
}

// PATCH {id, reviewed} — the app admin marks a store administrator's annotation as reviewed (decided) or puts it back.
// Money entries (bonus / deduction) are not annotations: they have nothing to review.
export async function PATCH(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  if (!isAppAdmin(staff)) return fail("Solo el administrador de la app revisa las anotaciones.", 403);
  const parsed = z.object({ id: z.string().regex(/^[\w-]{1,60}$/), reviewed: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const ref = adminDb.collection("payroll_events").doc(parsed.data.id);
  const found = (await ref.get()).data();
  if (!found || !mayUseBranch(staff, found.branch)) return fail("No autorizado", 403);
  if (ADMIN_ONLY.includes(found.type)) return fail("Un bono o descuento no se revisa.", 400);
  await ref.update({ reviewed_at: parsed.data.reviewed ? new Date().toISOString() : FieldValue.delete() });
  return NextResponse.json({ success: true });
}
