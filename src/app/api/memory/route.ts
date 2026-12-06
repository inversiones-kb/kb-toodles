import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { MEMORY_COLLECTION } from "@/lib/orders-db";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { ProductMemory } from "@/types/productMemory.types";

export const dynamic = "force-dynamic";

// GET /api/memory?branch=la-fria — everything remembered about that branch's products, by code.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch");
  if (!BUSINESS_BRANCHES.some((b) => b === branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  const snap = await adminDb.collection(MEMORY_COLLECTION).where("branch", "==", branch).get();
  const memory: Record<string, ProductMemory> = {};
  for (const d of snap.docs) memory[d.data().code] = d.data() as ProductMemory;
  return NextResponse.json({ success: true, memory });
}
