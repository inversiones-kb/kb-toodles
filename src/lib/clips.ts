import { FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { RegisterBalance } from "@/validations/registerBalance.validations";
import { computeRegisterBalanceDiff } from "@/utils/reconciliation.utils";
import { CAMERA_CHANNEL, clipId, clipWindows, expenseWindow, shiftHasCamera, wantsAutoClip, type ClipExpense } from "@/utils/clips";

// Video of the count for shifts that did not match. Clips live under clips/ in the default bucket (the bucket's
// lifecycle rule deletes that prefix after 3 days, see scripts/storage-lifecycle.json), the shared files of
// employees/ are untouched. The store's clipper program asks `pendingClips`, cuts each window from the DVR,
// uploads it with the signed URL and reports back with `finishClip`: the store never holds Storage credentials.

const SINCE_DAYS = 3; // never chase a window the DVR no longer has; matches the clips' own life
const MAX_TRIES = 3;
const bucket = () => getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);
const pathOf = (branch: string, id: string) => `clips/${branch}/${id}.mp4`;
const FRESH_MS = 2.9 * 24 * 3600e3; // the bucket deletes clips after 3 days: a "done" doc older than this has no file any more
const toDate = (v: unknown) => (v as { toDate?: () => Date })?.toDate?.() ?? new Date(v as string);

/** A done clip whose file is still in the bucket. */
const isFresh = (c: FirebaseFirestore.DocumentData) => c.status === "done" && Date.now() - toDate(c.done_at ?? c.end).getTime() < FRESH_MS;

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
  await planExpenseClips(branch);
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

/** Which shift (and expense) a video belongs to, for the modal's heading. */
export type ClipMeta = { caja: number; cashier: string; opened?: string; closed?: string; expense?: { description: string; amount: number; currency: string; at: string; ago?: number } };
export type ClipInfo = { status: "none" | "pending" | "done"; can_request: boolean; url?: string; start?: string; end?: string; channel?: number; meta?: ClipMeta; /** It existed but the bucket already deleted it (clips live 3 days). */ expired?: boolean };

const iso = (v: unknown) => (v ? toDate(v).toISOString() : undefined);
const firstWords = (u?: { name?: string; last_name?: string }) => `${String(u?.name ?? "").split(" ")[0]} ${String(u?.last_name ?? "").split(" ")[0]}`.trim();
const shiftMeta = (b: { checkout_number?: number; user_snapshot?: { name?: string; last_name?: string }; open_at?: unknown; closed_at?: unknown } | undefined): ClipMeta | undefined =>
  b ? { caja: Number(b.checkout_number), cashier: firstWords(b.user_snapshot), opened: iso(b.open_at), closed: iso(b.closed_at) } : undefined;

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
  const doc = snap.docs.filter((d) => isFresh(d.data())).sort((x, y) => length(x) - length(y))[0];
  const meta = shiftMeta(b);
  if (!doc) {
    if (snap.docs.some((d) => d.data().status === "pending")) return { status: "pending", can_request, meta };
    return { status: "none", can_request, meta, expired: snap.docs.some((d) => d.data().status === "done") };
  }
  const c = doc.data();
  const [url] = await bucket().file(c.path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 });
  return { status: "done", can_request, url, start: toDate(c.start).toISOString(), end: toDate(c.end).toISOString(), channel: c.channel as number, meta };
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
  if (cur && isFresh(cur) && same && !force) return { ok: true, branch: b.branch };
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

// ---- Video of expenses (see EXPENSE_* in utils/clips.ts) ----
type Ensure = "ok" | "new" | "early" | "nocamera"; // "new": a pending clip was just made (or re-opened)

/** Makes (or keeps) the clip doc of an expense. Its window must be over: the DVR cannot give a future minute. `force` cuts it again. */
async function ensureExpenseClip(branch: BusinessBranch, e: ClipExpense, force = false, auto = false): Promise<Ensure> {
  const w = expenseWindow(e, CAMERA_CHANNEL[branch]);
  if (!w) return "nocamera";
  if (w.end.getTime() > Date.now()) return "early";
  const ref = adminDb!.collection("clips").doc(clipId(branch, w));
  const cur = (await ref.get()).data();
  const expense_ids = Array.from(new Set([...((cur?.expense_ids as string[]) ?? []), e.id]));
  // the automatic pass leaves a done clip alone even if its file expired; an admin asking for it cuts it again
  if (cur?.status === "done" && !force && (auto || isFresh(cur))) {
    if (expense_ids.length !== (cur.expense_ids ?? []).length) await ref.update({ expense_ids });
    return "ok";
  }
  const same = !!cur && toDate(cur.end).getTime() === w.end.getTime();
  await ref.set(
    { branch, channel: w.channel, start: w.start, end: w.end, expense_ids, shift_id: e.shift_id, manual: true, status: "pending", path: pathOf(branch, ref.id), created_at: cur?.created_at ?? new Date(), ...(same && !force ? {} : { tries: 0, bytes: FieldValue.delete(), done_at: FieldValue.delete() }) },
    { merge: true },
  );
  return !cur || cur.status === "done" ? "new" : "ok";
}

const asExpense = (id: string, d: FirebaseFirestore.DocumentData): ClipExpense => ({ id, shift_id: d.shift_id, checkout_number: d.checkout_number, created_at: toDate(d.created_at), amount: d.amount, currency: d.currency, money_out_min_ago: typeof d.money_out_min_ago === "number" ? d.money_out_min_ago : undefined });

/** Big expenses of the last days get their video without anyone asking. Only the created_at range is queried (no composite index); the rest is filtered here. */
async function planExpenseClips(branch: BusinessBranch, sinceMs = SINCE_DAYS * 864e5): Promise<number> {
  if (!Object.keys(CAMERA_CHANNEL[branch]).length) return 0;
  const snap = await adminDb!.collection("expenses").where("created_at", ">=", new Date(Date.now() - sinceMs)).get();
  let made = 0;
  for (const d of snap.docs) {
    const x = d.data();
    if (x.branch === branch && !x.is_deleted && wantsAutoClip(x as ClipExpense) && (await ensureExpenseClip(branch, asExpense(d.id, x), false, true)) === "new") made++;
  }
  return made;
}

/** For the scheduler: big expenses of the last 2 hours whose window has just ended become clips; says how many are new (the caller rings the clipper). */
export const planRecentExpenseClips = (branch: BusinessBranch) => planExpenseClips(branch, 2 * 3600e3);

/** What the expense's video is: none, on its way, or a one-hour link. Same shape as a shift's. */
export async function expenseClipInfo(expenseId: string): Promise<ClipInfo> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const [snap, exp] = await Promise.all([adminDb.collection("clips").where("expense_ids", "array-contains", expenseId).get(), adminDb.collection("expenses").doc(expenseId).get()]);
  const x = exp.data();
  const can_request = !!x && !x.is_deleted && !!CAMERA_CHANNEL[x.branch as BusinessBranch]?.[x.checkout_number];
  const shift = x ? (await adminDb.collection("register_balances").doc(x.shift_id).get()).data() : undefined;
  const base = shiftMeta(shift) ?? (x ? { caja: Number(x.checkout_number), cashier: "" } : undefined);
  const meta = base && x ? { ...base, expense: { description: String(x.description ?? ""), amount: Number(x.amount), currency: String(x.currency), at: toDate(x.created_at).toISOString(), ago: typeof x.money_out_min_ago === "number" && x.money_out_min_ago > 0 ? x.money_out_min_ago : undefined } } : undefined;
  // the clip of the CURRENT window wins (an older, shorter one may still be around from when the rules were different)
  const w = x ? expenseWindow(asExpense(exp.id, x), CAMERA_CHANNEL[x.branch as BusinessBranch] ?? {}) : null;
  const current = w ? snap.docs.find((d) => d.id === clipId(x!.branch, w)) : undefined;
  const docs = current ? [current] : snap.docs;
  const done = docs.find((d) => isFresh(d.data()));
  if (!done) {
    if (docs.some((d) => d.data().status === "pending")) return { status: "pending", can_request, meta };
    return { status: "none", can_request, meta, expired: docs.some((d) => d.data().status === "done") };
  }
  const c = done.data();
  const [url] = await bucket().file(c.path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 });
  return { status: "done", can_request, url, start: toDate(c.start).toISOString(), end: toDate(c.end).toISOString(), channel: c.channel as number, meta };
}

/** An admin asks for an expense's video (or cuts it again). The caller rings the clipper afterwards. */
export async function requestExpenseClip(expenseId: string, force: boolean): Promise<{ ok: true; branch: BusinessBranch } | { ok: false; message: string }> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const doc = await adminDb.collection("expenses").doc(expenseId).get();
  const x = doc.data();
  if (!x || x.is_deleted) return { ok: false, message: "Gasto no encontrado" };
  const r = await ensureExpenseClip(x.branch as BusinessBranch, asExpense(doc.id, x), force);
  if (r === "nocamera") return { ok: false, message: "Esta caja no tiene cámara" };
  if (r === "early") return { ok: false, message: "Espera unos minutos: el video incluye los 3 minutos siguientes al gasto" };
  return { ok: true, branch: x.branch };
}

/** Per expense of a shift: is its video ready or being cut (for the mark in the expenses list). */
export async function expenseClipMarks(shiftId: string): Promise<Record<string, "done" | "pending">> {
  if (!adminDb) throw new Error("Firestore no disponible");
  const snap = await adminDb.collection("clips").where("shift_id", "==", shiftId).get();
  const marks: Record<string, "done" | "pending"> = {};
  for (const d of snap.docs) {
    const c = d.data();
    const ready = c.status === "done";
    if (ready && !(c.done_at && Date.now() - toDate(c.done_at).getTime() < FRESH_MS)) continue;
    for (const id of (c.expense_ids ?? []) as string[]) if (marks[id] !== "done") marks[id] = ready ? "done" : "pending";
  }
  return marks;
}
