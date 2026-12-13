import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { kioskKey } from "@/lib/payroll-kiosk";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const body = z.object({ branch: z.enum(BUSINESS_BRANCHES), rotate: z.boolean().optional() });

// POST — the key that authorizes the computer the admin is on as the store's attendance post. `rotate` makes a new one: every computer
// that had the old key stops working.
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false }, { status: 400 });
  return NextResponse.json({ success: true, key: await kioskKey(parsed.data.branch, parsed.data.rotate) });
}
