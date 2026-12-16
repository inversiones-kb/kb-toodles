import { FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { RegisterBalance } from "@/validations/registerBalance.validations";
import { computeRegisterBalanceDiff } from "@/utils/reconciliation.utils";
import { CAMERA_CHANNEL, clipId, clipWindows, shiftHasCamera } from "@/utils/clips";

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

/** Mismatched shifts of the last days that have a camera become `clips` docs (pending). Never re-opens a done one. */
async function planClips(branch: BusinessBranch): Promise<Set<string>> {
  const planned = new Set<string>();
  const db = adminDb!;
  const channels = CAMERA_CHANNEL[branch];
  if (!Object.keys(channels).length) return planned;
  const since = new Date(Date.now() - (SINCE_DAYS + 1) * 864e5);
  const snap = await db.collection("register_balances").where("branch", "==", branch).where("created_at", ">=", since).where("is_deleted", "==", false).get();
  const all = snap.docs.map((d) => ({ ...(d.data() as RegisterBalance), id: d.id }));
  const minClose = Date.now() - SINCE_DAYS * 864e5;
  const bad = all
    .filter((b) => b.status === "CHECKED" && !b.is_adjustment && b.closed_at && toDate(b.closed_at).getTime() >= minClose)
    .filter((b) => !computeRegisterBalanceDiff(b).isBalanced) // cash in pesos only: punto / pago móvil / Bs do not get a video
    .map((b) => ({ id: b.id, checkout_number: b.checkout_number, closed_at: toDate(b.closed_at) }));
  for (const w of clipWindows(bad, channels)) {
    const ref = db.collection("clips").doc(clipId(branch, w));
    planned.add(ref.id);
    const cur = (await ref.get()).data();
    // a done clip whose window changed (the rules changed since) is cut again over the same file
    const same = !!cur && toDate(cur.end).getTime() === w.end.getTime();
    if (cur?.status === "done" && same) continue;
    await ref.set(
      { branch, channel: w.channel, start: w.start, end: w.end, balance_ids: w.balance_ids, status: "pending", path: pathOf(branch, ref.id), created_at: cur?.created_at ?? new Date(), ...(same ? {} : { tries: 0, bytes: FieldValue.delete(), done_at: FieldValue.delete() }) },
      { merge: true },
    );
  }
  return planned;
}

/** Windows still to cut for this branch (planned from the shifts + asked by hand), each with its signed upload URL. */
export async function pendingClips(branch: BusinessBranch): Promise<ClipJob[]> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const planned = await planClips(branch);
  const snap = await adminDb.collection("clips").where("branch", "==", branch).where("status", "==", "pending").get();
  // an old automatic window (the rules changed since) is no longer wanted
  const docs = snap.docs.filter((d) => (d.data().tries ?? 0) < MAX_TRIES && (d.data().manual || planned.has(d.id))).sort((a, b) => Number(!!b.data().manual) - Number(!!a.data().manual));
  return Promise.all(
    docs.map(async (d) => {
      const c = d.data();
      const [upload_url] = await bucket().file(c.path).getSignedUrl({ version: "v4", action: "write", expires: Date.now() + 6 * 3600e3, contentType: "video/mp4" });
      return { id: d.id, channel: c.channel as number, start: toDate(c.start).toISOString(), end: toDate(c.end).toISOString(), upload_url };
    }),
  );
}

/** A clip asked by hand (any channel, past window of at most 30 minutes); the clipper picks it up like the others. */
export async function requestClip(branch: BusinessBranch, channel: number, start: Date, end: Date): Promise<string> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const ref = adminDb.collection("clips").doc(clipId(branch, { channel, start }));
  const cur = (await ref.get()).data();
  if (cur?.status === "done") return ref.id;
  await ref.set({ branch, channel, start, end, balance_ids: [], manual: true, status: "pending", tries: 0, path: pathOf(branch, ref.id), created_at: cur?.created_at ?? new Date() }, { merge: true });
  return ref.id;
}

/** The clipper says it uploaded the file (bytes) or could not (error). */
export async function finishClip(id: string, result: { bytes?: number; error?: string }) {
  if (!adminDb) throw new Error("Firestore no disponible");
  const ref = adminDb.collection("clips").doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.update(result.error ? { status: "pending", error: result.error.slice(0, 300), tries: FieldValue.increment(1) } : { status: "done", bytes: result.bytes ?? 0, done_at: new Date() });
  return true;
}

export type ClipInfo = { status: "none" | "pending" | "done"; can_request: boolean; url?: string; start?: string; end?: string; channel?: number };

/** What the shift's page shows: no clip, one on its way, or a short-lived link to watch it. */
export async function clipInfoFor(balanceId: string): Promise<ClipInfo> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const [snap, bal] = await Promise.all([
    adminDb.collection("clips").where("balance_ids", "array-contains", balanceId).get(),
    adminDb.collection("register_balances").doc(balanceId).get(),
  ]);
  const b = bal.data() as RegisterBalance | undefined;
  // a closed shift of a register that has a camera can have its video asked for, matched or not
  const can_request = !!b && !b.is_deleted && shiftHasCamera(b);
  // the shortest done clip wins: a shift is covered by its own 30 min, not by an older merged one
  const length = (d: { data: () => FirebaseFirestore.DocumentData }) => toDate(d.data().end).getTime() - toDate(d.data().start).getTime();
  const doc = snap.docs.filter((d) => d.data().status === "done").sort((x, y) => length(x) - length(y))[0];
  if (!doc) return { status: snap.empty ? "none" : "pending", can_request };
  const c = doc.data();
  const [url] = await bucket().file(c.path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 });
  return { status: "done", can_request, url, start: toDate(c.start).toISOString(), end: toDate(c.end).toISOString(), channel: c.channel as number };
}

/**
 * The admin asks for the video of one shift (matched or not): its own 25 min + tail on its register's camera.
 * `force` cuts it again even if it is already there ("recalcular"). The caller rings the clipper afterwards.
 */
export async function requestShiftClip(balanceId: string, force: boolean): Promise<{ ok: true; branch: BusinessBranch } | { ok: false; message: string }> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const b = (await adminDb.collection("register_balances").doc(balanceId).get()).data() as RegisterBalance | undefined;
  if (!b || b.is_deleted) return { ok: false, message: "Turno no encontrado" };
  if (!b.closed_at || b.status === "OPEN") return { ok: false, message: "El turno sigue abierto" };
  const w = clipWindows([{ id: balanceId, checkout_number: b.checkout_number, closed_at: toDate(b.closed_at) }], CAMERA_CHANNEL[b.branch])[0];
  if (!w) return { ok: false, message: "Esa caja no tiene cámara" };
  const ref = adminDb.collection("clips").doc(clipId(b.branch, w));
  const cur = (await ref.get()).data();
  const same = !!cur && toDate(cur.end).getTime() === w.end.getTime();
  if (cur?.status === "done" && same && !force) return { ok: true, branch: b.branch };
  await ref.set(
    {
      branch: b.branch, channel: w.channel, start: w.start, end: w.end,
      balance_ids: same ? Array.from(new Set([...(cur!.balance_ids as string[]), balanceId])) : [balanceId],
      manual: true, status: "pending", tries: 0, path: pathOf(b.branch, ref.id), created_at: cur?.created_at ?? new Date(),
      bytes: FieldValue.delete(), done_at: FieldValue.delete(),
    },
    { merge: true },
  );
  return { ok: true, branch: b.branch };
}

/** Shifts of a branch that have a saved video right now (the bucket deletes clips after 3 days, so older "done" docs do not count). */
export async function shiftsWithClip(branch: BusinessBranch): Promise<string[]> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const snap = await adminDb.collection("clips").where("branch", "==", branch).where("status", "==", "done").get();
  const since = Date.now() - 2.9 * 24 * 3600e3;
  const ids = new Set<string>();
  for (const d of snap.docs) {
    const c = d.data();
    if (c.done_at && toDate(c.done_at).getTime() >= since) for (const id of (c.balance_ids ?? []) as string[]) ids.add(id);
  }
  return [...ids];
}
