import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { mayUseBranch, payrollStaffOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { SHIFTS } from "@/types/employee.types";

export const dynamic = "force-dynamic";

const body = z.object({
  branch: z.enum(BUSINESS_BRANCHES),
  doc_number: z.coerce.number().int().min(1).max(999_999_999),
  name: z.string().trim().min(1).max(60),
  last_name: z.string().trim().min(1).max(60),
  shift: z.enum(SHIFTS),
});

// POST — the store administrator registers someone who is not in the system yet. They start active, paid the base of their shift (the app admin
// only enters Nómina → Sueldos for an extra). A cédula already in use by someone active is refused.
export async function POST(request: Request) {
  const staff = await payrollStaffOf(request);
  if (!staff || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, message: "Revisa los datos." }, { status: 400 });
  const d = parsed.data;
  if (!mayUseBranch(staff, d.branch)) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 403 });

  const same = await adminDb.collection("employees").where("doc_number", "==", d.doc_number).where("is_deleted", "==", false).get();
  if (same.docs.some((e) => e.data().status !== "TERMINATED")) return NextResponse.json({ success: false, message: "Esa cédula ya está registrada." }, { status: 409 });

  const at = new Date();
  const ref = await adminDb.collection("employees").add({
    name: d.name,
    last_name: d.last_name,
    doc_type: "V",
    doc_number: d.doc_number,
    shift: d.shift,
    branch: d.branch,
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
    self_registered: false,
    registered_by: staff.uid,
  });
  return NextResponse.json({ success: true, id: ref.id });
}
