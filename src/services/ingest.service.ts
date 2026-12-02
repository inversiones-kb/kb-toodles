import { adminDb } from "@/config/firebase-admin";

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

  await docRef.update({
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
