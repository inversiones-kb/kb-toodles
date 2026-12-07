import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { computeRegisterBalanceDiff } from "@/utils/reconciliation.utils";
import { type DayShiftSummary, type OrderSummaryForToday, todayItems } from "@/utils/today";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

/** What needs attention today: yesterday's registers of both branches and the orders. Firestore only. */
export async function buildToday(branch: BusinessBranch) {
  const db = adminDb;
  if (!db) throw new Error("Firestore unavailable");
  const now = Date.now();
  const yesterday = caracasDay(new Date(now - 864e5));
  const start = new Date(`${yesterday}T00:00:00-04:00`);
  const end = new Date(`${yesterday}T23:59:59.999-04:00`);

  const perBranch = await Promise.all(
    BUSINESS_BRANCHES.map(async (b) => {
      const snap = await db
        .collection("register_balances")
        .where("branch", "==", b)
        .where("created_at", ">=", start)
        .where("created_at", "<=", end)
        .where("is_deleted", "==", false)
        .get();
      return snap.docs.flatMap((d): DayShiftSummary[] => {
        const balance = d.data() as RegisterBalance & { is_adjustment?: boolean };
        if (balance.is_adjustment) return []; // catch-up periods closed as-is don't alert
        const result = balance.status === "CHECKED" ? computeRegisterBalanceDiff(balance) : null;
        return [{ branch: b, checkout_number: balance.checkout_number, status: balance.status, diff: result?.diff ?? null, balanced: result?.isBalanced ?? null }];
      });
    }),
  );

  const orders = await db
    .collection(ORDERS_COLLECTION)
    .where("is_deleted", "==", false)
    .select("ref", "supplier", "status", "sent_at", "received_at", "rectified_at", "updated_at", "diff_count")
    .get();

  const items = todayItems(
    perBranch.flat(),
    orders.docs.map((d) => ({ id: d.id, ...d.data() }) as OrderSummaryForToday),
    branch,
    now,
  );
  return { items, day: yesterday };
}
