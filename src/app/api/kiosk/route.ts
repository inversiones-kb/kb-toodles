import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { type Attendance, attendanceRef, onLunch, readAttendance } from "@/lib/attendance";
import { templatesOf } from "@/lib/fingerprints";
import { kioskBranch, postBranch } from "@/lib/payroll-kiosk";
import { SHIFTS } from "@/types/employee.types";
import { caracasDay } from "@/utils/checkout.utils";
import { caracasTime, minutesLate, type PayShift } from "@/utils/payroll";

export const dynamic = "force-dynamic";

// The attendance post in the store: they identify with their ID number (a fingerprint reader will replace it), register arrival with the
// money they came with, their own expenses during the day, and their exit. Works only from a computer the admin authorized.
const doc = z.coerce.number().int().min(1).max(999_999_999);
const money = z.number().min(0).max(1e9);
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lookup"), doc_number: doc }),
  // Fingerprint: the store's templates for the reader, and the person the reader says it is.
  z.object({ action: z.literal("templates") }),
  // Who is on shift in this store today, so nobody wonders whether they already marked their arrival. Names and times only, never money.
  z.object({ action: z.literal("present") }),
  z.object({ action: z.literal("identify"), employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/) }),
  z.object({ action: z.literal("register"), doc_number: doc, name: z.string().trim().min(1).max(60), last_name: z.string().trim().min(1).max(60), shift: z.enum(SHIFTS) }),
  z.object({ action: z.literal("arrive"), doc_number: doc, cash_in: money, method: z.enum(["huella", "cedula"]).optional() }),
  z.object({ action: z.literal("expense"), doc_number: doc, amount: z.number().positive().max(1e9), concept: z.string().trim().max(80).optional() }),
  z.object({ action: z.literal("leave"), doc_number: doc, cash_out: money, method: z.enum(["huella", "cedula"]).optional() }),
]);

const reply = (data: object, status = 200) => NextResponse.json({ success: status < 400, ...data }, { status });

const summary = (a?: Attendance) =>
  a?.in_at
    ? { arrival: a.arrival, late_min: a.late_min ?? 0, cash_in: a.cash_in ?? 0, expenses: a.expenses ?? [], leave: a.leave ?? null, cash_out: a.cash_out ?? null, request: a.exit_request ? { kind: a.exit_request.kind, at: a.exit_request.at } : null, lunch: onLunch(a), breaks: (a.breaks ?? []).length }
    : null;

export async function POST(request: Request) {
  if (!adminDb) return reply({ message: "No disponible" }, 503);
  const branch = await postBranch(request);
  if (!branch) return reply({ message: "Este computador no está autorizado como puesto de asistencia." }, 401);
  // The post only works with its own key (a device authorized as the store's post): Verónica's payroll flow and the cashiers' computers stay as they are.
  if (!(await kioskBranch(request.headers.get("x-kiosk-key")))) return reply({ message: "Por ahora la administradora toma la asistencia: avísale a ella." }, 403);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ message: "Revisa los datos." }, 400);
  const input = parsed.data;

  if (input.action === "present") {
    const date = caracasDay(new Date());
    const [marks, people] = await Promise.all([
      adminDb.collection("attendance").where("branch", "==", branch).where("date", "==", date).get(),
      adminDb.collection("employees").where("branch", "==", branch).where("is_deleted", "==", false).get(),
    ]);
    const names = new Map(people.docs.map((d) => [d.id, `${String(d.data().name ?? "").split(" ")[0]} ${String(d.data().last_name ?? "").charAt(0)}.`.trim()]));
    const list = marks.docs
      .map((d) => d.data() as Attendance)
      .filter((a) => a.in_at)
      .sort((a, b) => (a.in_at ?? "").localeCompare(b.in_at ?? ""))
      .map((a) => ({ name: names.get(a.employee_id) ?? "", arrival: a.arrival ?? "", leave: a.leave ?? null }));
    return reply({ present: list });
  }

  if (input.action === "templates") {
    try {
      return reply({ templates: (await templatesOf(branch)).map((t) => ({ id: t.employee_id, templates: t.templates })) });
    } catch (error) {
      console.error("Templates failed", error);
      return reply({ message: "No se pudieron leer las huellas." }, 500);
    }
  }

  let current: { id: string; data(): FirebaseFirestore.DocumentData | undefined } | undefined;
  if (input.action === "identify") {
    // The reader named them: only people of this store, and not ones who left.
    const one = await adminDb.collection("employees").doc(input.employee_id).get();
    current = one.exists && !one.data()?.is_deleted && one.data()?.branch === branch && one.data()?.status !== "TERMINATED" ? one : undefined;
  } else {
    const found = await adminDb.collection("employees").where("doc_number", "==", input.doc_number).where("is_deleted", "==", false).get();
    current = found.docs.find((d) => d.data().status !== "TERMINATED");
  }
  const now = new Date();
  const date = caracasDay(now);

  if (input.action === "register") {
    if (current) return reply({ message: "Esa cédula ya está registrada." }, 409);
    const at = new Date();
    await adminDb.collection("employees").add({
      name: input.name,
      last_name: input.last_name,
      doc_type: "V",
      doc_number: input.doc_number,
      shift: input.shift,
      branch,
      role: "VENDOR",
      salary: 0,
      position: "",
      status: "ACTIVE",
      email: "",
      address: "",
      phone: "",
      hired_at: at,
      birthdate: null,
      created_at: at,
      is_deleted: false,
      self_registered: true,
    });
    return reply({ message: "Listo, ya estás registrado. Ahora marca tu llegada." });
  }

  if (!current) return reply({ unknown: true, message: input.action === "identify" ? "No encontramos a esa persona." : "No encontramos esa cédula." }, 404);
  const e = current.data() ?? {};
  if (e.status === "SUSPENDED") return reply({ message: "No puedes registrarte hoy: habla con la administradora." }, 403);
  const shift = (e.shift ?? "FULL") as PayShift;
  const person = { name: String(e.name ?? "").split(" ")[0], pending: e.status === "PENDING", shift, doc_number: Number(e.doc_number) || 0 };
  const day = await readAttendance(current.id, date);
  const ref = attendanceRef(current.id, date);

  if (input.action === "lookup" || input.action === "identify") return reply({ employee: person, day: summary(day) });

  if (input.action === "arrive") {
    if (day?.in_at) return reply({ employee: person, day: summary(day), message: "Ya registraste tu llegada hoy." }, 409);
    const arrival = caracasTime(now);
    const next: Attendance = { employee_id: current.id, branch, date, shift, status: "PRESENT", justified: false, paid: false, arrival, late_min: minutesLate(shift, arrival), in_at: now.toISOString(), cash_in: input.cash_in, expenses: [], method_in: input.method ?? "cedula", source: "kiosk" };
    await ref.set({ ...day, ...next });
    return reply({ employee: person, day: summary(next), message: "Llegada registrada." });
  }

  if (!day?.in_at) return reply({ employee: person, day: null, message: "Primero registra tu llegada." }, 409);
  if (day.out_at) return reply({ employee: person, day: summary(day), message: "Ya registraste tu salida." }, 409);

  if (input.action === "expense") {
    if (onLunch(day)) return reply({ employee: person, day: summary(day), message: "Primero marca que ya volviste del almuerzo." }, 409);
    const expenses = [...(day.expenses ?? []), { amount: input.amount, concept: input.concept ?? "", at: now.toISOString() }];
    await ref.update({ expenses });
    return reply({ employee: person, day: summary({ ...day, expenses }), message: "Gasto anotado." });
  }

  // Leaving (lunch or end of shift) is registered by the store administrator from her sheet, after counting their money.
  return reply({ employee: person, day: summary(day), message: "Tu salida la registra la administradora: avísale cuando termines." }, 403);
}
