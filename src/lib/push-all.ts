import { adminDb } from "@/config/firebase-admin";
import { type PushSubscriptionData, sendPush } from "@/lib/web-push";

/** Wakes every subscribed device (only admins can subscribe) and forgets the ones that are gone. Returns how many took it. */
export async function pushAdmins(message: object): Promise<number> {
  let sent = 0;
  for (const doc of (await adminDb!.collection("push_subscriptions").get()).docs) {
    const status = await sendPush(doc.data() as PushSubscriptionData, message).catch(() => 0);
    if (status === 404 || status === 410) await doc.ref.delete();
    else if (status > 0 && status < 300) sent++;
  }
  return sent;
}
