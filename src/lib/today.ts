import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay } from "@/utils/checkout.utils";
import { computeBankDiffs, computeRegisterBalanceDiff } from "@/utils/reconciliation.utils";
import { type DayShiftSummary, type OrderSummaryForToday, type RestockNotice, todayItems } from "@/utils/today";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

/** A Firestore timestamp as the Caracas time, "2:25 pm". */
const hour = (value: unknown) => {
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.();
  return date ? date.toLocaleTimeString("en-US", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit" }).toLowerCase() : null;
};

/** The registers opened on one Caracas day (YYYY-MM-DD) in both branches. */
export const readDayShifts = (day: string) => readShifts(day, day);

/** Same, for a range of days (both included). */
export async function readShifts(from: string, to: string): Promise<DayShiftSummary[]> {
  const db = adminDb;
  if (!db) throw new Error("Firestore unavailable");
  const start = new Date(`${from}T00:00:00-04:00`);
  const end = new Date(`${to}T23:59:59.999-04:00`);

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
        const { name, last_name } = balance.user_snapshot ?? {};
        return [{
          id: d.id,
          branch: b,
          checkout_number: balance.checkout_number,
          cashier: [name, last_name].filter(Boolean).join(" ") || "sin cajero",
          short: [name, last_name].map((part) => part?.trim().split(" ")[0]).filter(Boolean).join(" ") || "sin cajero",
          status: balance.status,
          opened: hour(balance.open_at),
          closed: hour(balance.closed_at),
          counted: result?.totalCop ?? null,
          system: result ? result.totalCop - result.diff : null,
          // A shift still open has no money yet.
          bs_cop: (balance.money?.bs?.cash_system ?? 0) * (balance.money?.bs?.cash_cop_rate ?? 0),
          bank: result ? computeBankDiffs(balance) : [],
          diff: result?.diff ?? null,
          balanced: result?.isBalanced ?? null,
        }];
      });
    }),
  );
  return perBranch.flat();
}

/** What needs attention today: yesterday's registers of both branches and the orders. Firestore only. */
export async function buildToday(branch: BusinessBranch) {
  const db = adminDb;
  if (!db) throw new Error("Firestore unavailable");
  const now = Date.now();
  const yesterday = caracasDay(new Date(now - 864e5));
  const shifts = await readDayShifts(yesterday);

  const orders = await db
    .collection(ORDERS_COLLECTION)
    .where("is_deleted", "==", false)
    .select("ref", "supplier", "status", "sent_at", "received_at", "rectified_at", "updated_at", "diff_count")
    .get();

  const restockDocs = await Promise.all(BUSINESS_BRANCHES.map((b) => db.collection("restock_notice").doc(b).get()));
  const restock = Object.fromEntries(BUSINESS_BRANCHES.flatMap((b, i) => (restockDocs[i].exists ? [[b, restockDocs[i].data() as RestockNotice]] : [])));

  const items = todayItems(
    shifts,
    orders.docs.map((d) => ({ id: d.id, ...d.data() }) as OrderSummaryForToday),
    branch,
    now,
    restock,
  );
  return { items, day: yesterday };
}
