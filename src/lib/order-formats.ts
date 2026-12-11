import { adminDb } from "@/config/firebase-admin";
import { readDepartment } from "@/lib/product-families";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { normalize } from "@/utils/assistant";

// How a family (or one odd product) is ordered: unit, pieces per unit, cost, a note. Told by the administrator in
// the chat and kept so the next draft never asks again. Not tied to a supplier (it changes), and a family's
// format is the same in both stores (a dozen is a dozen).
export type OrderFormat = { unit: string; pieces: number | null; cost: number | null; note: string; label: string; scope: "family" | "product"; at: string };

const col = () => adminDb!.collection("order_formats");

/** The family this product sits in, and the key its format is kept under (its own code if it has no family or is an exception). */
export async function formatKey(branch: BusinessBranch, code: string, onlyProduct = false) {
  const own = { key: `product:${branch}:${code}`, label: code, scope: "product" as const };
  if (onlyProduct) return own;
  const d = await readDepartment(branch, code.slice(0, 2));
  const name = d.items.find((e) => e.c === code)?.f;
  return name ? { key: `family:${branch}:${normalize(name)}`, label: name, scope: "family" as const } : own;
}

/** What was told for this product: its own exception first, then its family's. */
export async function readFormat(branch: BusinessBranch, code: string): Promise<OrderFormat | null> {
  const family = await formatKey(branch, code);
  for (const key of [`product:${branch}:${code}`, family.key]) {
    const data = (await col().doc(key).get()).data() as OrderFormat | undefined;
    if (data) return data;
  }
  return null;
}

export async function saveFormat(branch: BusinessBranch, code: string, f: Pick<OrderFormat, "unit" | "pieces" | "cost" | "note">, onlyProduct: boolean) {
  const { key, label, scope } = await formatKey(branch, code, onlyProduct);
  const prev = (await col().doc(key).get()).data() as OrderFormat | undefined;
  const next: OrderFormat = { unit: f.unit || prev?.unit || "", pieces: f.pieces ?? prev?.pieces ?? null, cost: f.cost ?? prev?.cost ?? null, note: f.note || prev?.note || "", label, scope, at: new Date().toISOString() };
  await col().doc(key).set(next);
  return next;
}
