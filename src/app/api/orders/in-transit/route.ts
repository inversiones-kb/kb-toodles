import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { inTransit } from "@/lib/in-transit";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";

export type { InTransit } from "@/lib/in-transit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/orders/in-transit?branch= — by product code, what orders still have pending in ADN: ordered
// pieces (or what arrived, once received) minus what ADN's reception notes registered since the order was sent.
// Once ADN has them, the product has no modifier: it is plain stock.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const items = await inTransit(branch);
    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error("In-transit failed", error);
    return NextResponse.json({ success: false, message: "El servidor de la sucursal no responde" }, { status: 502 });
  }
}
