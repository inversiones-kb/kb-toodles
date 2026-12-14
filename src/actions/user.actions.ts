"use server";

import { adminDb } from "@/config/firebase-admin";
import { isAdminToken } from "@/lib/require-admin";
import { CustomApiResponse } from "@/types/coreTypes";
import { USER_ROLE_MAP } from "@/types/user.types";
import { API_MESSAGES } from "@/utils/apiUtils";
import {
  createUserSchema,
  User,
  type UserInput,
} from "@/validations/user.validations";

// Loaded only when an action runs, never when a page that imports these actions is compiled: firebase-admin/auth pulls in
// jwks-rsa -> jose (ESM-only), and loading it at import time crashes the dev server on Node 24 ("Unexpected module status 0").
const loadAuth = async () => (await import("@/config/firebase-admin-auth")).adminAuth;

export async function createUserAction(
  formData: UserInput,
  idToken: string | undefined,
): Promise<CustomApiResponse> {
  try {
    // A server action is a public endpoint: the client's RoleGuard is no barrier.
    if (!(await isAdminToken(idToken)))
      return { success: false, message: "No autorizado" };
    const adminAuth = await loadAuth();
    if (!adminAuth || !adminDb)
      return { success: false, message: API_MESSAGES.users.error };
    // 1. Validamos los datos nuevamente en el servidor por seguridad estricta
    const parsedData = createUserSchema.parse(formData);

    // 2. Creamos el usuario en Firebase Auth usando el SDK de Admin
    // Esto NO cierra la sesión del administrador en el navegador
    const userRecord = await adminAuth.createUser({
      email: parsedData.email,
      password: parsedData.password,
      displayName: `${parsedData.name} ${parsedData.last_name}`,
    });

    // 3. Preparamos el documento para Firestore (excluyendo la contraseña)
    const now = new Date();
    const userDocument: Omit<User, "branch_data" | "role_data"> = {
      id: userRecord.uid,
      is_deleted: false,
      deleted_at: null,
      email: parsedData.email,
      employee_id: parsedData.employee_id,
      is_active: parsedData.is_active,
      last_name: parsedData.last_name,
      name: parsedData.name,
      role: parsedData.role,
      extra_roles: parsedData.extra_roles ?? [],
      branch: parsedData.branch,

      created_at: now,
      uid: userRecord.uid,
    };

    // 4. Guardamos en la colección 'users' usando el mismo UID de Auth
    await adminDb.collection("users").doc(userRecord.uid).set(userDocument);

    return {
      success: true,
      data: { uid: userRecord.uid },
      message: API_MESSAGES.users.created,
    };
  } catch (error: any) {
    console.error("Error en Server Action createUser:", error);

    // Manejo de errores amigable para la UI
    if (error.code === "auth/email-already-exists") {
      return {
        success: false,
        message: API_MESSAGES.login.emailAlreadyExists,
      };
    }

    return {
      success: false,
      message: API_MESSAGES.users.error,
    };
  }
}

// Server actions are public endpoints: every one here checks the caller's ID token itself.
export async function adminResetPassword(uid: string, newPassword: string, idToken: string | undefined) {
  try {
    if (!(await isAdminToken(idToken))) return { success: false, error: "No autorizado" };
    const adminAuth = await loadAuth();
    if (!adminAuth) {
      return { success: false, error: "Firebase Admin no está disponible." };
    }

    // Validar que la contraseña tenga al menos 6 caracteres (regla de Firebase)
    if (newPassword.length < 6) {
      return {
        success: false,
        error: "La contraseña debe tener al menos 6 caracteres.",
      };
    }

    // Actualizamos la credencial directamente en Auth sin pedir confirmaciones
    await adminAuth.updateUser(uid, {
      password: newPassword,
    });

    return { success: true };
  } catch (error) {
    console.error("Error al forzar cambio de clave:", error);
    return { success: false, error: "No se pudo actualizar la contraseña." };
  }
}

export async function migrateCashierPasswords(idToken: string | undefined) {
  try {
    if (!(await isAdminToken(idToken))) return { success: false, message: "No autorizado" };
    const adminAuth = await loadAuth();
    if (!adminDb || !adminAuth) {
      return {
        success: false,
        message: "Firebase Admin no está disponible.",
      };
    }

    // 1. Buscamos solo a los cajeros en Firestore
    const snapshot = await adminDb
      .collection("users")
      .where("role", "==", "CASHIER")
      .get();

    if (snapshot.empty) {
      return {
        success: false,
        message: "No se encontraron cajeros en la base de datos.",
      };
    }

    const report = { successes: 0, failures: 0, errors: [] as string[] };

    // 2. Iteramos usando un bucle for...of para procesarlos secuencialmente
    // y no saturar los límites de peticiones (rate limits) de Firebase Auth
    for (const doc of snapshot.docs) {
      const userData = doc.data();
      const employee = await adminDb
        .doc(`employees/${userData.employee_id}`)
        .get();

      const uid = doc.id;
      const docNumber = employee.data()?.doc_number;

      // Validación de existencia
      if (!docNumber) {
        report.failures++;
        report.errors.push(
          `El cajero ${userData.name} (UID: ${uid}) no tiene cédula registrada.`,
        );
        continue;
      }

      // 🔥 REGLA DE FIREBASE: Las contraseñas deben ser strings de mínimo 6 caracteres.
      // Si guardas la cédula como número, hay que convertirla a string.

      const newPassword = String(docNumber).trim();

      if (newPassword.length < 6) {
        report.failures++;
        report.errors.push(
          `La cédula de ${userData.name} es muy corta (${newPassword}). Firebase exige 6 caracteres mínimo.`,
        );
        continue;
      }

      try {
        // 3. Sobreescribimos la contraseña en Auth
        await adminAuth.updateUser(uid, {
          password: newPassword,
        });
        report.successes++;
      } catch (authError: any) {
        report.failures++;
        report.errors.push(
          `Error en Auth para ${userData.name}: ${authError.message}`,
        );
      }
    }

    return {
      success: true,
      message: `Migración completada. Éxitos: ${report.successes}. Fallos: ${report.failures}`,
      report,
    };
  } catch (error) {
    console.error("Error crítico en la migración:", error);
    throw new Error("Fallo la ejecución del script de migración.");
  }
}
