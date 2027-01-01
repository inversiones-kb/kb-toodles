import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { computeQuincena, type Line, periodId } from "@/lib/payroll-period";
import { adminUidOf } from "@/lib/require-admin";
import { toPay } from "@/utils/pay-explain";
import { hasData, quincenaDates } from "@/utils/payroll";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const query = z.object({ branch: z.enum(BUSINESS_BRANCHES), year: z.coerce.number().int().min(2024).max(2100), month: z.coerce.number().int().min(1).max(12), half: z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)])) });
const parse = (request: Request) => query.safeParse(Object.fromEntries(new URL(request.url).searchParams));

// GET — the quincena as it stands now, and its closed copy if the admin already closed it.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const q = parse(request);
  if (!q.success) return fail("Datos inválidos", 400);
  const { branch, year, month, half } = q.data;
  // Before the payroll started being used there is no data: nothing is computed.
  if (!hasData(year, month, half)) return NextResponse.json({ success: true, noData: true, dates: quincenaDates(year, month, half), lines: [], noSalary: [], closed: null });
  // ?ensayo=1 reads the rehearsal copy (scripts/payroll-rehearsal.ts --keep) instead of the real closed period, so receipts can be previewed before closing.
  const rehearsal = new URL(request.url).searchParams.get("ensayo") === "1";
  const [now, closed] = await Promise.all([computeQuincena(branch, year, month, half), adminDb.collection("payroll_periods").doc((rehearsal ? "ENSAYO_" : "") + periodId(branch, year, month, half)).get()]);
  const saved = closed.data();
  return NextResponse.json({ success: true, ...now, closed: saved ? { at: saved.closed_at as string, total: saved.total as number, lines: JSON.parse(saved.lines) as Line[] } : null });
}

// POST — close it: saves the lines as they are. Not while there are days nobody marked, so nothing is paid by guessing.
export async function POST(request: Request) {
  const uid = await adminUidOf(request);
  if (!uid || !adminDb) return fail("No autorizado", 401);
  const q = parse(request);
  if (!q.success) return fail("Datos inválidos", 400);
  const { branch, year, month, half } = q.data;
  if (!hasData(year, month, half)) return fail("Esa quincena no tiene datos.", 400);
  const { lines } = await computeQuincena(branch, year, month, half);
  const open = lines.filter((l) => l.unmarked.length);
  if (open.length) return fail(`Faltan días por marcar: ${open.map((l) => `${l.name.split(" ")[0]} (${l.unmarked.length})`).join(", ")}.`, 409);
  // Someone came and nobody registered their exit: the day's window must settle it first (the screen also blocks this; the server must too).
  const noExit = lines.filter((l) => l.open?.length);
  if (noExit.length) return fail(`Faltan salidas por registrar: ${noExit.map((l) => `${l.name.split(" ")[0]} (${l.open!.length})`).join(", ")}.`, 409);
  await adminDb
    .collection("payroll_periods")
    .doc(periodId(branch, year, month, half))
    .set({ branch, year, month, half, lines: JSON.stringify(lines), total: lines.reduce((s, l) => s + (l.left ? 0 : toPay(l)), 0), closed_at: new Date().toISOString(), closed_by: uid });
  return NextResponse.json({ success: true });
}

// DELETE — reopen a closed quincena to correct it.
export async function DELETE(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return fail("No autorizado", 401);
  const q = parse(request);
  if (!q.success) return fail("Datos inválidos", 400);
  const { branch, year, month, half } = q.data;
  if (!hasData(year, month, half)) return fail("Esa quincena no tiene datos.", 400);
  await adminDb.collection("payroll_periods").doc(periodId(branch, year, month, half)).delete();
  return NextResponse.json({ success: true });
}
