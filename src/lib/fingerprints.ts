import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Fingerprint templates (never images), sealed with AES-256-GCM before they reach Firestore, server only. An employee belongs to one
// store, so a store's reader only ever receives that store's templates. The reader's own program does the matching (see
// docs/plan-nomina.md, "Contrato del lector"): this file only keeps and hands out the templates.
const COLLECTION = "fingerprints";
export const MAX_TEMPLATES = 5;

function key() {
  const bytes = process.env.FINGERPRINT_KEY ? Buffer.from(process.env.FINGERPRINT_KEY, "base64") : null;
  if (!bytes || bytes.length !== 32) throw new Error("FINGERPRINT_KEY is not set (32 random bytes in base64)");
  return bytes;
}

export function seal(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

export function unseal(sealed: string) {
  const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export async function saveTemplates(employeeId: string, branch: BusinessBranch, templates: string[], by: string) {
  await adminDb!
    .collection(COLLECTION)
    .doc(employeeId)
    .set({ employee_id: employeeId, branch, sealed: seal(JSON.stringify(templates.slice(0, MAX_TEMPLATES))), count: Math.min(templates.length, MAX_TEMPLATES), enrolled_at: new Date().toISOString(), enrolled_by: by });
}

/** Who has a fingerprint registered, without opening any template. */
export async function enrolledIds() {
  const snap = await adminDb!.collection(COLLECTION).select("count").get();
  return snap.docs.map((d) => d.id);
}

/** The templates of one store, to hand to that store's reader. */
export async function templatesOf(branch: BusinessBranch) {
  const snap = await adminDb!.collection(COLLECTION).where("branch", "==", branch).get();
  return snap.docs.map((d) => ({ employee_id: d.id, templates: JSON.parse(unseal(d.data().sealed)) as string[] }));
}

/** Does this person already have a fingerprint registered? */
export const hasTemplates = async (employeeId: string) => (await adminDb!.collection(COLLECTION).doc(employeeId).get()).exists;

export const deleteTemplates = (employeeId: string) => adminDb!.collection(COLLECTION).doc(employeeId).delete();
