import { adminDb } from "@/config/firebase-admin";
import { computeRegisterBalanceDiff, isCleanShift } from "@/utils/reconciliation.utils";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

// Shared by POST /api/ingest (legacy push from master-machine) and
// POST /api/ingest/pull (app asks the agent). Only ever writes the "_system"
// money fields and flips status to CHECKED - never the cashier's own counts.
export interface IngestMoney {
  cop: { system: number };
  bs: { pos_system: number; mobile_system: number; cash_system?: number; cash_cop_rate?: number };
}

export type IngestResult =
  | { ok: true }
  | { ok: false; status: 404 | 409; message: string };

export async function applyIngest(
  docId: string,
  money: IngestMoney,
  allowChecked = false,
): Promise<IngestResult> {
  if (!adminDb) throw new Error("Firebase Admin failed to initialize");

  const docRef = adminDb.collection("register_balances").doc(docId);
  const doc = await docRef.get();

  if (!doc.exists) {
    return { ok: false, status: 404, message: `No register_balances doc with id=${docId}` };
  }
  const status = doc.data()?.status;
  const isEligible = status === "PENDING" || (allowChecked && status === "CHECKED");
  if (!isEligible) {
    return {
      ok: false,
      status: 409,
      message: `register_balances/${docId} is not eligible (status=${status}) - already reconciled or not ready`,
    };
  }

  // ADN's own COP-per-Bs rate is only a default: never overwrite a rate an
  // admin already set on this doc.
  const rate = money.bs.cash_cop_rate ?? 0;
  const hasRate = Boolean(doc.data()?.money?.bs?.cash_cop_rate);
  const defaultRate =
    (money.bs.cash_system ?? 0) > 0 && rate > 0 && !hasRate
      ? { "money.bs.cash_cop_rate": rate }
      : {};

  const before = { ...(doc.data() as RegisterBalance), id: docId };
  // The punto batch is per register and day: judge it with the register's other shifts of that day.
  const openAt = (before.open_at as unknown as { toDate: () => Date }).toDate();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Caracas" }).format(openAt);
  const sameDay = before.first_check
    ? []
    : (
        await adminDb
          .collection("register_balances")
          .where("open_at", ">=", new Date(`${day}T00:00:00-04:00`))
          .where("open_at", "<=", new Date(`${day}T23:59:59.999-04:00`))
          .get()
      ).docs.map((d) => ({ ...(d.data() as RegisterBalance), id: d.id })).filter((b) => b.branch === before.branch); // branch in memory: no composite index
  const firstCheck = before.first_check
    ? {}
    : {
        first_check: {
          clean: isCleanShift({
            ...before,
            money: {
              ...before.money,
              cop: { ...before.money.cop, system: money.cop.system },
              bs: { ...before.money.bs, ...money.bs, cash_cop_rate: before.money.bs.cash_cop_rate || rate },
            },
          }, sameDay.map((b) => (b.id === docId ? { ...b, status: "CHECKED" as const, money: { ...b.money, bs: { ...b.money.bs, pos_system: money.bs.pos_system } } } : b))),
          at: new Date(),
        },
      };

  await docRef.update({
    ...firstCheck,
    ...defaultRate,
    "money.cop.system": money.cop.system,
    "money.bs.pos_system": money.bs.pos_system,
    "money.bs.mobile_system": money.bs.mobile_system,
    "money.bs.cash_system": money.bs.cash_system ?? 0,
    status: "CHECKED",
    updated_at: new Date(),
  });

  // Guard: Bs cash is never legitimate, so any amount is a cashier mistake.
  // Fired here (not on a timer) so n8n always sees the just-ingested values.
  const cashBs = money.bs.cash_system ?? 0;
  if (cashBs > 0 && process.env.N8N_BS_CASH_WEBHOOK_URL) {
    const d = doc.data()!;
    const closed = d.closed_at?.toDate?.() as Date | undefined;
    try {
      await fetch(process.env.N8N_BS_CASH_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          branch: d.branch,
          checkout_number: d.checkout_number,
          cashier: `${d.user_snapshot?.name ?? ""} ${d.user_snapshot?.last_name ?? ""}`.trim(),
          date: closed?.toISOString() ?? null,
          cash_bs: cashBs,
          doc_id: docId,
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      // A failed alert must never fail the ingest itself.
      console.error("Bs-cash webhook failed:", e);
    }
  }
  return { ok: true };
}

// A closed shift with money counted and no ADN sales in its window is a cashier
// mistake too: record it before the admin fixes the window and it reconciles fine.
export async function markNoAdnData(docId: string): Promise<void> {
  const ref = adminDb!.collection("register_balances").doc(docId);
  const balance = (await ref.get()).data() as RegisterBalance | undefined;
  if (balance?.status !== "PENDING" || balance.first_check) return;
  if (computeRegisterBalanceDiff(balance).totalCop <= 0) return;
  await ref.update({ first_check: { clean: false, at: new Date() } });
}
