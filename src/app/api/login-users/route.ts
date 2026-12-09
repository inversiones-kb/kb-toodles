import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

// GET /api/login-users?branch= — who can be picked on the login screen, before anyone has signed in.
// Only what the screen shows (name and email); the browser can no longer read the users collection.
export async function GET(request: Request) {
  if (!adminDb) return NextResponse.json({ success: false, message: "Sin base de datos" }, { status: 500 });
  const branch = new URL(request.url).searchParams.get("branch");
  const snap = await adminDb.collection("users").where("is_active", "==", true).where("is_deleted", "==", false).get();
  const users = snap.docs
    .map((d) => d.data())
    .filter((u) => !branch || !(BUSINESS_BRANCHES as readonly string[]).includes(branch) || u.branch === branch || u.role === "ADMIN")
    .map((u) => ({ name: u.name, last_name: u.last_name, email: u.email }));
  return NextResponse.json({ success: true, users });
}
