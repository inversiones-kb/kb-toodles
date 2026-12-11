import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { restockCount } from "@/lib/assistant-tools";
import { buildToday } from "@/lib/today";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { type PushSubscriptionData, sendPush } from "@/lib/web-push";
import { noticeOf } from "@/utils/today";

export const maxDuration = 60;

// POST — the morning notification: only if the "Hoy" board has something to act on (drafts alone don't
// count). First it counts what is worth ordering in each store. Called by n8n (n8n-workflows/kb-toodles/daily-push.json); same key as the cash pull.
export async function POST(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  try {
    // Count what is worth ordering (slow: asks ADN) and keep it for the "Hoy" board. A store that doesn't answer is skipped.
    await Promise.all(
      BUSINESS_BRANCHES.map((b) =>
        restockCount(b)
          .then((r) => adminDb!.collection("restock_notice").doc(b).set({ ...r, at: new Date().toISOString() }))
          .catch((e) => console.error("Restock count failed", b, e)),
      ),
    );
    const { items } = await buildToday("la-fria");
    const urgent = items.filter((i) => i.tone !== "default").length;
    if (!urgent) return NextResponse.json({ success: true, pending: 0, sent: 0 });
    const subs = await adminDb.collection("push_subscriptions").get();
    let sent = 0;
    const message = noticeOf(items);
    for (const doc of subs.docs) {
      const status = await sendPush(doc.data() as PushSubscriptionData, message);
      if (status === 404 || status === 410) await doc.ref.delete();
      else if (status < 300) sent++;
      else console.error("Push rejected", status);
    }
    return NextResponse.json({ success: true, pending: urgent, sent });
  } catch (error) {
    console.error("Push job failed", error);
    return NextResponse.json({ success: false, message: "No se pudo enviar" }, { status: 502 });
  }
}
