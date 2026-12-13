import { randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb } from "@/config/firebase-admin";
import { userOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";

// The attendance post: one defined computer in each store. The admin authorizes it once (it keeps this key); everything it sends carries
// the key, which names the store. Changing the key stops every computer that had the old one.
const REF = (branch: BusinessBranch) => adminDb!.collection("payroll_settings").doc(`kiosk_${branch}`);

export async function kioskKey(branch: BusinessBranch, rotate = false) {
  const current = (await REF(branch).get()).data()?.token as string | undefined;
  const token = current && !rotate ? current : randomBytes(24).toString("hex");
  if (token !== current) await REF(branch).set({ token, rotated_at: new Date().toISOString() });
  return `${branch}:${token}`;
}

/** The store a computer's key belongs to, or null if it is not (or no longer) authorized. */
export async function kioskBranch(given: string | null): Promise<BusinessBranch | null> {
  const [branch, token] = (given ?? "").split(":");
  if (!BUSINESS_BRANCHES.includes(branch as BusinessBranch) || !token || !adminDb) return null;
  const real = (await REF(branch as BusinessBranch).get()).data()?.token as string | undefined;
  if (!real || real.length !== token.length || !timingSafeEqual(Buffer.from(real), Buffer.from(token))) return null;
  return branch as BusinessBranch;
}

/** The store of this request: the key of an authorized computer, or else the signed-in cashier's own store (the register's computer is the post). */
export async function postBranch(request: Request): Promise<BusinessBranch | null> {
  // The address names the store (x-branch); it must agree with what the computer or the person really is.
  const asked = request.headers.get("x-branch");
  const byKey = await kioskBranch(request.headers.get("x-kiosk-key"));
  if (byKey) return !asked || asked === byKey ? byKey : null;
  const user = await userOf(request);
  // The app's admin has no store of their own: the address says which one they work for (to register people from their own phone).
  if (user?.role === "ADMIN" && BUSINESS_BRANCHES.includes(asked as BusinessBranch)) return asked as BusinessBranch;
  if (user && asked && user.branch !== asked) return null;
  return user && BUSINESS_BRANCHES.includes(user.branch as BusinessBranch) ? (user.branch as BusinessBranch) : null;
}
