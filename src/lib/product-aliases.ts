import { adminDb } from "@/config/firebase-admin";
import { familiesOf } from "@/lib/product-families";
import type { BusinessBranch } from "@/types/businessBranch.types";

/**
 * Other names of a product, a family or a whole group of families ("moña" for the hair ties), as suppliers or she call them. Only in our app.
 * One document per store, the map as a JSON string (Firestore caps index entries per document).
 * Keys: the product code, `f|<department>|<family name>` or `g|<department>|<group name>`. ponytail: a renamed family or group
 * loses its names.
 */
export type Aliases = Record<string, string[]>;

const MAX_PER_KEY = 12;
const ref = (branch: BusinessBranch) => adminDb!.collection("product_aliases").doc(branch);
const parse = (data: { names?: string } | undefined): Aliases => (data?.names ? JSON.parse(data.names) : {});

export const readAliases = async (branch: BusinessBranch) => parse((await ref(branch).get()).data());

/** Changes some keys inside a transaction, so two confirmations at once do not erase each other. */
export async function changeAliases(branch: BusinessBranch, change: (all: Aliases) => void) {
  await adminDb!.runTransaction(async (t) => {
    const all = parse((await t.get(ref(branch))).data());
    change(all);
    for (const [key, names] of Object.entries(all)) {
      // The newest stay when there are too many.
      if (names.length) all[key] = [...new Set(names)].slice(-MAX_PER_KEY);
      else delete all[key];
    }
    t.set(ref(branch), { names: JSON.stringify(all), updated_at: new Date().toISOString() });
  });
}

/** Puts on each product its own other names, its family's and its group's. A failure leaves the catalog as it was. */
export async function attachAliases<T extends { code: string; aliases?: string[] }>(branch: BusinessBranch, products: T[]): Promise<T[]> {
  try {
    const all = await readAliases(branch);
    const departments = new Set(Object.keys(all).flatMap((k) => (/^[fg]\|/.test(k) ? [k.split("|")[1]] : [])));
    const families = departments.size ? await familiesOf(branch, products.map((p) => p.code).filter((c) => departments.has(c.slice(0, 2)))) : new Map<string, { family: string; group: string }>();
    for (const p of products) {
      const mine = families.get(p.code);
      const dept = p.code.slice(0, 2);
      const names = [...(all[p.code] ?? []), ...(mine ? [...(all[`f|${dept}|${mine.family}`] ?? []), ...(all[`g|${dept}|${mine.group}`] ?? [])] : [])];
      if (names.length) p.aliases = [...new Set(names)];
    }
  } catch (error) {
    console.error("Other names failed to load", error);
  }
  return products;
}
