import { adminDb } from "@/config/firebase-admin";

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
export type CashierUserResult = { ok: true } | { ok: false; message: string; status: number };

/**
 * Gives an active employee their own cashier user: role CASHIER, their store, their cédula as the first password, email "name+surname@kb.com"
 * (a number is added if taken). Refuses someone who already has one. The caller checks who may do it.
 */
export async function createCashierUser(employeeId: string, createdBy: string): Promise<CashierUserResult> {
  const fail = (message: string, status: number): CashierUserResult => ({ ok: false, message, status });
  if (!adminDb) return fail("Sin base de datos", 500);
  const ref = adminDb.collection("employees").doc(employeeId);
  const e = (await ref.get()).data();
  if (!e || e.is_deleted) return fail("Ese empleado ya no existe.", 404);
  if (e.status !== "ACTIVE") return fail("Solo un empleado activo puede tener usuario.", 409);
  const password = String(e.doc_number ?? "").trim();
  if (password.length < 6) return fail("La cédula de este empleado es muy corta para ser su clave.", 409);
  const linked = await adminDb.collection("users").where("employee_id", "==", ref.id).get();
  if (linked.docs.some((u) => !u.data().is_deleted)) return fail("Este empleado ya tiene usuario.", 409);

  const { adminAuth } = await import("@/config/firebase-admin-auth");
  const base = plain(String(e.name).split(" ")[0]) + plain(String(e.last_name).split(" ")[0]);
  if (!base) return fail("El nombre del empleado no sirve para el correo.", 409);
  for (let n = 0; n < 6; n++) {
    const email = `${base}${n ? n + 1 : ""}@kb.com`;
    try {
      const rec = await adminAuth.createUser({ email, password, displayName: `${e.name} ${e.last_name}` });
      await adminDb.collection("users").doc(rec.uid).set({
        id: rec.uid, uid: rec.uid, email, name: e.name, last_name: e.last_name, role: "CASHIER", extra_roles: [], branch: e.branch,
        employee_id: ref.id, is_active: true, is_deleted: false, deleted_at: null, created_at: new Date(), created_by: createdBy,
      });
      // Having a cashier user makes them a cashier: the employee list and the payroll roles show it.
      await ref.update({ role: "CASHIER", updated_at: new Date() });
      return { ok: true };
    } catch (err) {
      if ((err as { code?: string }).code !== "auth/email-already-exists") {
        console.error("Crear usuario de cajera:", err);
        return fail("No se pudo crear el usuario.", 500);
      }
    }
  }
  return fail("No se encontró un correo libre para este nombre.", 409);
}

/** When a contract ends the person's own cashier user stops working: inactive in the app and disabled in Firebase Auth. An ADMIN user is never touched. */
export async function deactivateUserOf(employeeId: string) {
  if (!adminDb) return;
  const linked = await adminDb.collection("users").where("employee_id", "==", employeeId).get();
  const { adminAuth } = await import("@/config/firebase-admin-auth");
  for (const u of linked.docs) {
    if (u.data().is_deleted || u.data().role === "ADMIN") continue;
    await u.ref.update({ is_active: false, updated_at: new Date() });
    await adminAuth.updateUser(u.id, { disabled: true }).catch((err) => console.error("Desactivar usuario:", err));
  }
}
