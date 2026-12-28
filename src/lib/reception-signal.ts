import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";

/**
 * "Something changed in this store's reception": the only thing a phone may watch without signing in, so it holds
 * a time and nothing else (the orders, with amounts and costs, stay closed). Screens read the news through the server.
 */
export async function signalReception(branches: BusinessBranch[]) {
  // A missed signal only delays a screen: never fail the write that caused it.
  await Promise.all(branches.map((b) => adminDb!.collection("reception_signals").doc(b).set({ at: Date.now() }))).catch(() => {});
}
