import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { type Attendance, attendanceRef, onLunch, readAttendance } from "@/lib/attendance";
import { hasTemplates, saveTemplates, templatesOf } from "@/lib/fingerprints";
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
  // Their first fingerprint, taken at the post (three captures of one finger, already confirmed by the screen). Only for someone with none.
  z.object({ action: z.literal("enroll"), doc_number: doc, templates: z.array(z.string().min(100).max(10_000)).min(1).max(5) }),
  z.object({ action: z.literal("identify"), employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/) }),
  z.object({ action: z.literal("register"), doc_number: doc, name: z.string().trim().min(1).max(60), last_name: z.string().trim().min(1).max(60), shift: z.enum(SHIFTS), templates: z.array(z.string().min(100).max(10_000)).min(1).max(5) }),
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
  // The post's own key, read once (each read of Firestore is ~100 ms on every tap of a finger).
  const byKey = await kioskBranch(request.headers.get("x-kiosk-key"));
  const asked = request.headers.get("x-branch");
  if (byKey && asked && asked !== byKey) return reply({ message: "Este computador no está autorizado como puesto de asistencia." }, 401);
  // The post only works with its own key (a device authorized as the store's post): Verónica's payroll flow and the cashiers' computers stay as they are.
  if (!byKey) return (await postBranch(request)) ? reply({ message: "Por ahora la administradora toma la asistencia: avísale a ella." }, 403) : reply({ message: "Este computador no está autorizado como puesto de asistencia." }, 401);
  const branch = byKey;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ message: "Revisa los datos." }, 400);
  const input = parsed.data;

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
    // The person and their fingerprint are created together, only once the finger was taken: nobody is left half registered.
    if (current) return reply({ message: "Esa cédula ya está registrada." }, 409);
    const at = new Date();
    const ref = adminDb.collection("employees").doc();
    await ref.set({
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
    await saveTemplates(ref.id, branch, input.templates, "puesto");
    const label = `${input.name} ${input.last_name}`.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    const employee = { id: ref.id, name: input.name.split(" ")[0], label, finger: true, pending: false, shift: input.shift, doc_number: Number(input.doc_number) || 0 };
    return reply({ employee, employee_id: ref.id, day: null, message: "Listo, ya estás registrado." });
  }

  if (!current) return reply({ unknown: true, message: input.action === "identify" ? "No encontramos a esa persona." : "No encontramos esa cédula." }, 404);
  const e = current.data() ?? {};
  if (e.status === "SUSPENDED") return reply({ message: "No puedes registrarte hoy: habla con la administradora." }, 403);
  const shift = (e.shift ?? "FULL") as PayShift;
  const needsFinger = input.action === "lookup" || input.action === "identify" || input.action === "enroll";
  // Both reads at once: they do not depend on each other.
  const [finger, day] = await Promise.all([needsFinger ? hasTemplates(current.id) : true, readAttendance(current.id, date)]);
  const person = { id: current.id, name: String(e.name ?? "").split(" ")[0], label: `${e.name ?? ""} ${e.last_name ?? ""}`.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c: string) => c.toUpperCase()), finger, pending: e.status === "PENDING", shift, doc_number: Number(e.doc_number) || 0 };
  const ref = attendanceRef(current.id, date);

  if (input.action === "lookup" || input.action === "identify") return reply({ employee: person, day: summary(day) });

  if (input.action === "enroll") {
    if (finger) return reply({ employee: person, employee_id: current.id, day: summary(day), message: "Ya tienes huella registrada." }, 409);
    await saveTemplates(current.id, branch, input.templates, "puesto");
    return reply({ employee: { ...person, finger: true }, employee_id: current.id, day: summary(day), message: "Huella registrada." });
  }

  if (input.action === "arrive") {
    // The ID number alone is the way in only for someone with no fingerprint: whoever has one marks with it.
    if ((input.method ?? "cedula") === "cedula" && (await hasTemplates(current.id))) return reply({ message: "Ya tienes tu huella registrada: marca con ella." }, 403);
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
