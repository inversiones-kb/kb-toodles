import { NextRequest, NextResponse } from "next/server";
import { ringClipper } from "@/lib/clipper-bell";
import { planRecentExpenseClips } from "@/lib/clips";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// POST — every couple of minutes (n8n expense-clips.json): large expenses whose 3 minutes after have just passed get
// their clip, and the store's clipper is rung so it is cut at once. Same key as the cash pull.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  try {
    const made: Record<string, number> = {};
    for (const branch of BUSINESS_BRANCHES) {
      made[branch] = await planRecentExpenseClips(branch);
      if (made[branch] > 0) await ringClipper(branch);
    }
    return NextResponse.json({ success: true, made });
  } catch (error) {
    console.error("Expense clips job failed", error);
    return NextResponse.json({ success: false, message: "No se pudo" }, { status: 500 });
  }
}
