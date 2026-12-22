import { db } from "@/firebaseConfig";
import { authFetch } from "@/lib/auth-fetch";
import {
  collection,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { CustomApiResponse } from "@/types/coreTypes";
import { API_MESSAGES } from "@/utils/apiUtils";
import { EmployeeInput } from "@/validations/employee.validations";

export const createEmployee = async (
  data: EmployeeInput,
): Promise<CustomApiResponse> => {
  console.log(data);

  const coll = collection(db, "employees");
  try {
    const newDoc = await addDoc(coll, {
      ...data,
      created_at: new Date(),
      is_deleted: false,
    });
    return {
      success: true,
      message: API_MESSAGES.employee.created,
    };
  } catch (error) {
    console.log(error);
    return {
      success: false,
      message: API_MESSAGES.employee.error,
    };
  }
};

export const updateEmployee = async (
  id: string,
  data: Partial<EmployeeInput>,
): Promise<CustomApiResponse> => {
  console.log(`Actualizando empleado ${id}:`, data);

  // 1. Obtenemos la referencia directa al documento único
  const ref = doc(db, "employees", id);

  try {
    // 2. Ejecutamos la actualización parcial en Firestore
    await updateDoc(ref, {
      ...data,
      updated_at: new Date(), // Rastro de auditoría indispensable para la edición
    });

    return {
      success: true,
      message: API_MESSAGES.employee.updated,
    };
  } catch (error) {
    console.error(`Error crítico al actualizar el proveedor ${id}:`, error);
    return {
      success: false,
      message:
        API_MESSAGES.employee.error ||
        "Ocurrió un error al procesar la solicitud.",
    };
  }
};

export const terminateEmployee = async (
  id: string,
  reason: string,
  day: string, // YYYY-MM-DD, last day of the contract
): Promise<CustomApiResponse> => {
  // Through the server: it also switches off the person's own cashier user (one path with the day sheet's button).
  try {
    const res = await authFetch("/api/payroll/employee/terminate", { method: "POST", body: JSON.stringify({ employee_id: id, day, reason }) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) return { success: false, message: data?.message ?? API_MESSAGES.employee.error };
    return { success: true, data: { id }, message: API_MESSAGES.employee.terminated };
  } catch (error) {
    console.error(`Error al terminar el contrato ${id}:`, error);
    return { success: false, message: API_MESSAGES.employee.error };
  }
};

export const softDeleteEmployee = async (
  id: string,
): Promise<CustomApiResponse> => {
  try {
    // 1. Obtenemos la referencia directa al documento en la colección
    const shiftRef = doc(db, "employees", id);

    // 2. Ejecutamos un updateDoc para cambiar su estado de visibilidad
    await updateDoc(shiftRef, {
      is_deleted: true, // Flag central para filtrar en las consultas del frontend
      deleted_at: new Date(), // Rastro de auditoría indispensable
    });

    return {
      success: true,
      data: { id: id },
      message: API_MESSAGES.employee.deleted,
    };
  } catch (error: any) {
    console.error(`Error al eliminar para el ID ${id}:`, error);

    return {
      success: false,
      message: API_MESSAGES.employee.error,
    };
  }
};

export const hardDeleteEmployee = async (
  id: string,
): Promise<CustomApiResponse> => {
  try {
    // 1. Obtenemos la referencia directa al documento en la colección
    const ref = doc(db, "employees", id);

    // 2. Ejecutamos un deleteDoc para eliminarlo de la base de datos
    await deleteDoc(ref);

    return {
      success: true,
      data: { id: id },
      message: API_MESSAGES.employee.deleted,
    };
  } catch (error: any) {
    console.error(`Error al eliminar para el ID ${id}:`, error);

    return {
      success: false,
      message: API_MESSAGES.employee.error,
    };
  }
};
