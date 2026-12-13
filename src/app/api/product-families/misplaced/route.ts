import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { misplacedFor, regroupFor } from "@/lib/product-misplaced";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

// GET /api/product-families/misplaced?branch= — products that look filed in the wrong family or group (admins). Read only.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const branch = BUSINESS_BRANCHES.find((b) => b === new URL(request.url).searchParams.get("branch"));
  if (!branch) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  try {
    const [cases, families] = await Promise.all([misplacedFor(branch), regroupFor(branch)]);
    return NextResponse.json({ success: true, cases, families });
  } catch {
    return NextResponse.json({ success: false, message: "No se pudo revisar: el servidor de ADN no respondió" }, { status: 502 });
  }
}
