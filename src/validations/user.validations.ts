import {
  BUSINESS_BRANCH_MAP,
  BUSINESS_BRANCHES,
} from "@/types/businessBranch.types";
import { USER_ROLE_MAP } from "@/types/user.types";
import { z } from "zod";

export const createUserSchema = z.object({
  name: z.string().min(1, "Ingresa el nombre del usuario"),
  last_name: z.string().min(1, "Ingresa el apellido del usuario"),
  role: z.enum(["ADMIN", "CASHIER", "VENDOR", "STORE_ADMIN"], {
    required_error: "El rol en la plataforma es obligatorio",
    invalid_type_error: "El rol seleccionado no es válido",
  }),
  email: z
    .string()
    .email("Ingresa un email válido")
    .min(1, "Ingresa el email de este usuario"),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  employee_id: z
    .string()
    .min(1, "Debes vincular este usuario a un empleado real"),
  is_active: z.boolean().default(true),
  /** Powers on top of `role` (the rules of Firestore only look at `role`): e.g. a cashier who is also the store administrator. */
  extra_roles: z.array(z.enum(["ADMIN", "CASHIER", "VENDOR", "STORE_ADMIN"])).optional(),
  branch: z.enum(BUSINESS_BRANCHES, { message: "Sucursal inválida" }),
});

export const userSchema = createUserSchema.omit({ password: true }).extend({});

// Tipo para el formulario de creación/edición de usuarios
export type UserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof userSchema>;

export type User = z.infer<typeof userSchema> & {
  uid: string;
  id: string;

  created_at: Date;

  role_data: (typeof USER_ROLE_MAP)["ADMIN"];
  branch_data: (typeof BUSINESS_BRANCH_MAP)["la-fria"];

  is_deleted: boolean;
  deleted_at: Date | null;
};
