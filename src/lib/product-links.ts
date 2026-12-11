import { adminDb } from "@/config/firebase-admin";
import { linkIndex, type LinkIndex } from "@/utils/link-index";

/**
 * Which product is which in each branch. One entry per real product: its code in every branch that sells it
 * (null = confirmed not sold there). Only codes: names, prices and stock always come from ADN.
 * Stored as JSON strings in chunks of 500 (Firestore caps index entries per doc), so a full read is ~15 reads.
 */
export type ProductLink = { id: string; codes: Record<string, string | null> };

const CHUNK = 500;
const col = () => adminDb!.collection("product_links");

export async function readLinks(): Promise<ProductLink[][]> {
  const snap = await col().get();
  return snap.docs
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map((d) => JSON.parse(d.data().items) as ProductLink[]);
}

/** Merges decisions into the stored links. A code already in another product is refused, never moved. */
export async function saveLinks(incoming: Record<string, string | null>[]): Promise<number> {
  const chunks = await readLinks();
  const byCode = new Map<string, ProductLink>();
  chunks.forEach((c) => c.forEach((p) => Object.entries(p.codes).forEach(([b, code]) => code && byCode.set(`${b}:${code}`, p))));
  const touched = new Set<ProductLink>();
  const created: ProductLink[] = [];

  for (const codes of incoming) {
    const owners = new Set(Object.entries(codes).flatMap(([b, code]) => (code && byCode.get(`${b}:${code}`)) || []));
    if (owners.size > 1) throw new Error(`Los códigos ${JSON.stringify(codes)} ya pertenecen a productos distintos`);
    const product = [...owners][0] ?? { id: `p_${Math.random().toString(36).slice(2, 10)}`, codes: {} };
    if (!owners.size) created.push(product);
    for (const [b, code] of Object.entries(codes)) {
      const mine = product.codes[b];
      if (mine && code && mine !== code) throw new Error(`El producto ${product.id} ya tiene otro código en ${b}`);
      product.codes[b] = code ?? mine ?? null;
      if (code) byCode.set(`${b}:${code}`, product);
    }
    touched.add(product);
  }

  const dirty = new Set<number>();
  chunks.forEach((c, i) => c.some((p) => touched.has(p)) && dirty.add(i));
  for (const p of created) {
    if (!chunks.length || chunks[chunks.length - 1].length >= CHUNK) chunks.push([]);
    chunks[chunks.length - 1].push(p);
    dirty.add(chunks.length - 1);
  }
  const batch = adminDb!.batch();
  for (const i of dirty) batch.set(col().doc(`c${i}`), { items: JSON.stringify(chunks[i]) });
  await batch.commit();
  return touched.size;
}

/** Undoes one decision: the product holding that code goes back to pending. */
export async function removeLink(branch: string, code: string): Promise<boolean> {
  const chunks = await readLinks();
  const i = chunks.findIndex((c) => c.some((p) => p.codes[branch] === code));
  if (i < 0) return false;
  await col().doc(`c${i}`).set({ items: JSON.stringify(chunks[i].filter((p) => p.codes[branch] !== code)) });
  return true;
}

let cached: { at: number; index: Promise<LinkIndex> } | null = null;
/** For lookups: reused for a few minutes; if it can't be read, pairing falls back to names. */
export function cachedLinks(): Promise<LinkIndex> {
  if (!cached || Date.now() - cached.at > 3 * 60_000) {
    const index = readLinks().then((chunks) => linkIndex(chunks.flat()));
    cached = { at: Date.now(), index };
    index.catch(() => (cached = null));
  }
  return cached.index.catch((error) => {
    console.error("Product links unavailable", error);
    return new Map() as LinkIndex;
  });
}
