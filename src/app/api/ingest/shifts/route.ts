import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { getShiftWindows } from "@/services/shift-windows.service";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

// Tells master-machine which register_balances shifts exist for a given
// branch/checkout/date, each with its own time window (see
// shift-windows.service.ts for how windows are computed).
export async function GET(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  if (!adminDb) {
    return NextResponse.json(
      { success: false, message: "Firebase Admin failed to initialize" },
      { status: 500 },
    );
  }

  const { searchParams } = new URL(req.url);
  const branch = searchParams.get("branch");
  const checkoutNumberRaw = searchParams.get("checkout_number");
  const date = searchParams.get("date");
  const includeChecked = searchParams.get("include_checked") === "true";

  if (
    !branch ||
    !(BUSINESS_BRANCHES as readonly string[]).includes(branch) ||
    !checkoutNumberRaw ||
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return NextResponse.json(
      { success: false, message: "Missing or invalid branch/checkout_number/date" },
      { status: 400 },
    );
  }
  const checkoutNumber = Number(checkoutNumberRaw);
  if (!Number.isFinite(checkoutNumber)) {
    return NextResponse.json(
      { success: false, message: "checkout_number must be a number" },
      { status: 400 },
    );
  }

  try {
    const shifts = await getShiftWindows(branch, checkoutNumber, date, includeChecked);
    return NextResponse.json({ success: true, shifts });
  } catch (error) {
    console.error("Error in /api/ingest/shifts:", error);
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
