import { getStorage } from "firebase-admin/storage";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { RegisterBalance } from "@/validations/registerBalance.validations";
import { isCleanShift } from "@/utils/reconciliation.utils";
import { CAMERA_CHANNEL, clipId, clipWindows } from "@/utils/clips";

// Video of the count for shifts that did not match. Clips live under clips/ in the default bucket (the bucket's
// lifecycle rule deletes that prefix after 3 days, see scripts/storage-lifecycle.json), the shared files of
// employees/ are untouched. The store's clipper program asks `pendingClips`, cuts each window from the DVR,
// uploads it with the signed URL and reports back with `finishClip`: the store never holds Storage credentials.

const SINCE_DAYS = 3; // never chase a window the DVR no longer has; matches the clips' own life
const MAX_TRIES = 3;
const bucket = () => getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);
const pathOf = (branch: string, id: string) => `clips/${branch}/${id}.mp4`;
const toDate = (v: unknown) => (v as { toDate?: () => Date })?.toDate?.() ?? new Date(v as string);

export type ClipJob = { id: string; channel: number; start: string; end: string; upload_url: string };

/** Mismatched shifts of the last days that have a camera, as windows still to cut. Creates their `clips` docs. */
export async function pendingClips(branch: BusinessBranch): Promise<ClipJob[]> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const channels = CAMERA_CHANNEL[branch];
  if (!Object.keys(channels).length) return [];
  const since = new Date(Date.now() - (SINCE_DAYS + 1) * 864e5);
  const snap = await adminDb
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("created_at", ">=", since)
    .where("is_deleted", "==", false)
    .get();
  const all = snap.docs.map((d) => ({ ...(d.data() as RegisterBalance), id: d.id }));
  const minClose = Date.now() - SINCE_DAYS * 864e5;
  const bad = all
    .filter((b) => b.status === "CHECKED" && !b.is_adjustment && b.closed_at && toDate(b.closed_at).getTime() >= minClose)
    .filter((b) => !isCleanShift(b, all))
    .map((b) => ({ id: b.id, checkout_number: b.checkout_number, closed_at: toDate(b.closed_at) }));

  const jobs: ClipJob[] = [];
  for (const w of clipWindows(bad, channels)) {
    const id = clipId(branch, w);
    const ref = adminDb.collection("clips").doc(id);
    const cur = await ref.get();
    const data = cur.data();
    if (data?.status === "done" || (data?.tries ?? 0) >= MAX_TRIES) continue;
    await ref.set(
      { branch, channel: w.channel, start: w.start, end: w.end, balance_ids: w.balance_ids, status: "pending", tries: (data?.tries ?? 0) + 1, path: pathOf(branch, id), created_at: data?.created_at ?? new Date() },
      { merge: true },
    );
    const [upload_url] = await bucket().file(pathOf(branch, id)).getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + 6 * 3600e3,
      contentType: "video/mp4",
    });
    jobs.push({ id, channel: w.channel, start: w.start.toISOString(), end: w.end.toISOString(), upload_url });
  }
  return jobs;
}

/** The clipper says it uploaded the file (bytes) or could not (error). */
export async function finishClip(id: string, result: { bytes?: number; error?: string }) {
  if (!adminDb) throw new Error("Firestore no disponible");
  const ref = adminDb.collection("clips").doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.update(result.error ? { status: "failed", error: result.error.slice(0, 300) } : { status: "done", bytes: result.bytes ?? 0, done_at: new Date() });
  return true;
}

/** A short-lived link to watch the clip that covers this shift, or null when there is none (yet). */
export async function clipUrlFor(balanceId: string): Promise<{ url: string; start: string; end: string } | null> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const snap = await adminDb.collection("clips").where("balance_ids", "array-contains", balanceId).get();
  const doc = snap.docs.find((d) => d.data().status === "done");
  if (!doc) return null;
  const c = doc.data();
  const [url] = await bucket().file(c.path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 });
  return { url, start: toDate(c.start).toISOString(), end: toDate(c.end).toISOString() };
}
