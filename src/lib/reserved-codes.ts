import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Codes given to products that are not in ADN yet (server only). A code stays here: once ADN loads the product the
// catalog's highest code already covers it, and until then no other new product of the department gets it.
const COLLECTION = "reserved_codes";

export async function reservedCodes(branch: BusinessBranch, prefix?: string) {
  const all = adminDb!.collection(COLLECTION).where("branch", "==", branch);
  const snap = await (prefix ? all.where("dept", "==", prefix) : all).get();
  return snap.docs.map((d) => d.data().code as string);
}

/** Takes the code for this proposal; false if another product already holds it. Tapping the same proposal twice is fine. */
export async function reserveCode(branch: BusinessBranch, code: string, name: string, proposalId: string) {
  const ref = adminDb!.collection(COLLECTION).doc(`${branch}_${code}`);
  try {
    await ref.create({ branch, code, dept: code.slice(0, 2), name, proposal_id: proposalId, created_at: new Date().toISOString() });
    return true;
  } catch {
    return (await ref.get()).data()?.proposal_id === proposalId;
  }
}
