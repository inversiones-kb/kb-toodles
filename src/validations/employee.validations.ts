import * as z from "zod";
import { customDateSchema, fileSchema } from "./firebase.validations";
import { USER_ROLE_MAP, USER_ROLES } from "@/types/user.types";
import { createFileSchema } from "./file.validations";
import { FileMetadata } from "@/types/file.types";
import {
  EMPLOYEE_STATUS_MAP,
  EMPLOYEE_STATUSES,
  SHIFT_MAP,
  SHIFTS,
} from "@/types/employee.types";
import {
  BUSINESS_BRANCH_MAP,
  BUSINESS_BRANCHES,
} from "@/types/businessBranch.types";

export const createEmployeeSchema = z.object({
  cv_attachment: createFileSchema(5, ["application/pdf"]).optional(), // Máximo 5MB, solo PDF
  rif_attachment: createFileSchema(5, ["application/pdf"]).optional(), // Máximo 5MB, solo PDF

  name: z.string().min(1, "Campo obligatorio"),
  last_name: z.string().min(1, "Campo obligatorio"),
  email: z.string().email("Correo inválido"),
  shift: z.enum(SHIFTS, { message: "Turno inválido" }),
  address: z.string().min(1, "Dirección inválida"),
  phone: z.string().min(1, "Teléfono inválido"),
  role: z.enum(USER_ROLES, { message: "Rol inválido" }),
  // 0 = the base salary of their shift (see `effectiveSalary`); an own amount only for an extra.
  salary: z.coerce.number().min(0, "No puede ser negativo"),
  /** false = registered only to charge at a register: ignored by attendance, pay and quincenas. */
  in_payroll: z.boolean().default(true),
  doc_type: z.enum(["V", "J", "E"]),
  doc_number: z.coerce.number().min(1, "Número de documento inválido"),
  birthdate: customDateSchema,
  hired_at: customDateSchema,

  status: z
    .enum(EMPLOYEE_STATUSES, { message: "Estado inválido" })
    .default("ACTIVE"),

  branch: z.enum(BUSINESS_BRANCHES, { message: "Sucursal inválida" }),
});

export const employeeSchema = createEmployeeSchema.extend({
  photo: z.string(),
  files: z.array(fileSchema), // CustomFile[]
  payments: z.array(
    z.object({
      amount: z.number(),
      created_at: z.date(),
      receipt: z.object({
        url: z.string(),
        name: z.string(),
        ref: z.string(),
        created_at: z.string(),
      }),
    }),
  ), // EmployeePayment[]

  created_at: z.date(),
});

export type EmployeeInput = z.input<typeof createEmployeeSchema>;
export type EmployeeOutput = z.output<typeof createEmployeeSchema>;

export type Employee = Omit<
  z.infer<typeof employeeSchema>,
  "cv_attachment" | "rif_attachment"
> & {
  id: string;

  terminated_at?: Date | null;
  termination_reason?: string; // Opcional: "Renuncia", "Despido justificado", etc.

  role_data: (typeof USER_ROLE_MAP)["ADMIN"];
  shift_data: (typeof SHIFT_MAP)["AFTERNOON"];
  branch_data: (typeof BUSINESS_BRANCH_MAP)["la-fria"];
  status_data: (typeof EMPLOYEE_STATUS_MAP)["ACTIVE"];

  is_deleted: boolean;
  deleted_at: Date;

  cv_attachment: FileMetadata | null;
  rif_attachment: FileMetadata | null;
};
