import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { deleteTemplates, enrolledIds, MAX_TEMPLATES, saveTemplates } from "@/lib/fingerprints";
import { adminUidOf } from "@/lib/require-admin";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const id = z.string().min(1).max(60).regex(/^[\w-]+$/);

// GET — who has a fingerprint registered (ids only).
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  return NextResponse.json({ success: true, enrolled: await enrolledIds() });
}

const body = z.object({ employee_id: id, templates: z.array(z.string().min(20).max(40_000)).min(1).max(MAX_TEMPLATES) });

// POST — registers (replaces) the fingerprint templates of one employee, captured by the reader of their store.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const person = (await adminDb.collection("employees").doc(parsed.data.employee_id).get()).data();
  if (!person || person.is_deleted) return fail("Ese empleado ya no existe.", 404);
  try {
    await saveTemplates(parsed.data.employee_id, person.branch, parsed.data.templates, uid);
  } catch (error) {
    console.error("Fingerprint save failed", error);
    return fail("No se pudo guardar la huella (falta la clave de cifrado en el servidor).", 500);
  }
  return NextResponse.json({ success: true });
}

// DELETE ?employee_id= — removes their fingerprint (they left, or it reads badly and must be redone).
export async function DELETE(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const employee = id.safeParse(new URL(request.url).searchParams.get("employee_id"));
  if (!employee.success) return fail("Datos inválidos", 400);
  await deleteTemplates(employee.data);
  return NextResponse.json({ success: true });
}
