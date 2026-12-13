import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";

// One document per employee per day (`{employeeId}_{YYYY-MM-DD}`): what the attendance post recorded (arrival, their own money, expenses,
// exit) and what the admin decided for the day (absence, rest). Server only.
export type Expense = { amount: number; concept: string; at: string };
export type Attendance = {
  employee_id: string;
  branch: BusinessBranch;
  date: string;
  shift: string;
  /** PRESENT: worked. ABSENT: did not come. REST: weekly rest day. WORKED_REST: worked its rest day in a busy season (one extra day). */
  status: "PRESENT" | "ABSENT" | "REST" | "WORKED_REST";
  /** Absence only: justified by the admin, and whether that day is still paid. Unjustified absences take the day off the pay. */
  justified?: boolean;
  paid?: boolean;
  note?: string;
  arrival?: string;
  late_min?: number;
  in_at?: string;
  cash_in?: number;
  expenses?: Expense[];
  leave?: string;
  out_at?: string;
  cash_out?: number;
  cash_diff?: number;
  /** The admin looked at a difference in their money. */
  cash_reviewed?: boolean;
  /** How they identified themselves at the post. */
  method_in?: "huella" | "cedula";
  method_out?: "huella" | "cedula";
  source: "kiosk" | "admin";
  /** Fixes made after the fact by whoever runs the day sheet: who, when, and what the fields held before. */
  corrections?: { by: string; at: string; was: Record<string, unknown> }[];
};

export const attendanceRef = (employeeId: string, date: string) => adminDb!.collection("attendance").doc(`${employeeId}_${date}`);
export const readAttendance = async (employeeId: string, date: string) => (await attendanceRef(employeeId, date).get()).data() as Attendance | undefined;
