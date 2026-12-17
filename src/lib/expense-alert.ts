import { adminDb } from "@/config/firebase-admin";
import { mayUseBranch } from "@/lib/require-admin";
import { type PushSubscriptionData, sendPush } from "@/lib/web-push";
import { wantsAutoClip } from "@/utils/clips";

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

/**
 * A large expense was just registered: wake the administrator's devices once (the expense remembers it was announced).
 * Its video is cut a few minutes later by the scheduler (`planRecentExpenseClips`): it needs the 3 minutes after the expense.
 */
export async function alertBigExpense(expenseId: string, user: { uid: string; role: string; branch: string }): Promise<{ ok: true; sent: number } | { ok: false; status: number; message: string }> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const ref = adminDb.collection("expenses").doc(expenseId);
  const x = (await ref.get()).data();
  if (!x || x.is_deleted) return { ok: false, status: 404, message: "Gasto no encontrado" };
  if (!(user.role === "ADMIN" || (user.uid === x.user_id && mayUseBranch(user, x.branch)))) return { ok: false, status: 403, message: "No autorizado" };
  if (!wantsAutoClip(x as { amount: number; currency: string })) return { ok: true, sent: 0 };
  // announce once, even if the cashier's phone retries
  const first = await adminDb.runTransaction(async (tx) => {
    if ((await tx.get(ref)).data()?.alerted_at) return false;
    tx.update(ref, { alerted_at: new Date() });
    return true;
  });
  if (!first) return { ok: true, sent: 0 };

  const shift = (await adminDb.collection("register_balances").doc(x.shift_id).get()).data();
  const who = String(shift?.user_snapshot?.name ?? "").split(" ")[0];
  const message = {
    title: `Gasto alto · Caja ${x.checkout_number}`,
    body: `${cop(x.amount)} · ${String(x.description ?? "").trim() || "sin concepto"}${who ? ` (${who})` : ""}. El video estará listo en unos minutos.`,
    url: `/${x.branch}/dashboard/cuadre-de-cajas?gasto=${expenseId}`,
    tag: `gasto-${expenseId}`,
  };
  let sent = 0;
  for (const doc of (await adminDb.collection("push_subscriptions").get()).docs) {
    const status = await sendPush(doc.data() as PushSubscriptionData, message).catch(() => 0);
    if (status === 404 || status === 410) await doc.ref.delete();
    else if (status > 0 && status < 300) sent++;
  }
  return { ok: true, sent };
}
