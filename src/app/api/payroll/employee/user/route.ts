import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

const body = z.object({ employee_id: z.string().min(1).max(60).regex(/^[\w-]+$/) });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

// POST — the store administrator gives a cashier login to someone on her payroll, so every employee charges with their own user.
// Same recipe the app admin uses by hand: role CASHIER, their store, their cédula as the first password, email "name+surname@kb.com".
// Only for an active employee of her own store who has no user yet.
export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);

  const ref = adminDb.collection("employees").doc(parsed.data.employee_id);
  const e = (await ref.get()).data();
  if (!e || e.is_deleted) return fail("Ese empleado ya no existe.", 404);
  if (!mayUseBranch(staff, e.branch)) return fail("No autorizado", 403);
  if (e.status !== "ACTIVE") return fail("Solo un empleado activo puede tener usuario.", 409);
  const password = String(e.doc_number ?? "").trim();
  if (password.length < 6) return fail("La cédula de este empleado es muy corta para ser su clave.", 409);
  const linked = await adminDb.collection("users").where("employee_id", "==", ref.id).get();
  if (linked.docs.some((u) => !u.data().is_deleted)) return fail("Este empleado ya tiene usuario.", 409);

  const { adminAuth } = await import("@/config/firebase-admin-auth");
  if (!adminAuth) return fail("No se pudo crear el usuario.", 500);
  const base = plain(String(e.name).split(" ")[0]) + plain(String(e.last_name).split(" ")[0]);
  if (!base) return fail("El nombre del empleado no sirve para el correo.", 409);
  for (let n = 0; n < 6; n++) {
    const email = `${base}${n ? n + 1 : ""}@kb.com`;
    try {
      const rec = await adminAuth.createUser({ email, password, displayName: `${e.name} ${e.last_name}` });
      await adminDb.collection("users").doc(rec.uid).set({
        id: rec.uid, uid: rec.uid, email, name: e.name, last_name: e.last_name, role: "CASHIER", extra_roles: [], branch: e.branch,
        employee_id: ref.id, is_active: true, is_deleted: false, deleted_at: null, created_at: new Date(), created_by: staff.uid,
      });
      return NextResponse.json({ success: true });
    } catch (err) {
      if ((err as { code?: string }).code !== "auth/email-already-exists") {
        console.error("Crear usuario de cajera:", err);
        return fail("No se pudo crear el usuario.", 500);
      }
    }
  }
  return fail("No se encontró un correo libre para este nombre.", 409);
}
