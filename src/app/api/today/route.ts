import { NextResponse } from "next/server";
import { adminUidOf } from "@/lib/require-admin";
import { buildToday } from "@/lib/today";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

// GET /api/today?branch= — the "Hoy" board (admins). `branch` only decides where order links open.
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const asked = new URL(request.url).searchParams.get("branch");
  const branch = BUSINESS_BRANCHES.find((b) => b === asked) ?? "la-fria";
  try {
    return NextResponse.json({ success: true, ...(await buildToday(branch)) });
  } catch (error) {
    console.error("Today failed", error);
    return NextResponse.json({ success: false, message: "No se pudo cargar" }, { status: 500 });
  }
}
