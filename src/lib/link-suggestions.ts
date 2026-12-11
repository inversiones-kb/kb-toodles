import { adminDb } from "@/config/firebase-admin";
import type { LinkSuggestion } from "@/utils/product-links.utils";

/** The AI's suggested twins, in chunks of 500 as JSON strings (like product_links). Replaced by colon code, never deleted. */
const CHUNK = 500;
const col = () => adminDb!.collection("product_link_suggestions");

export async function readSuggestions(): Promise<LinkSuggestion[]> {
  const snap = await col().get();
  return snap.docs.flatMap((d) => JSON.parse(d.data().items) as LinkSuggestion[]);
}

export async function writeSuggestions(incoming: LinkSuggestion[]) {
  const merged = new Map((await readSuggestions()).map((s) => [s.colon, s]));
  for (const s of incoming) merged.set(s.colon, s);
  const all = [...merged.values()];
  const batch = adminDb!.batch();
  for (let i = 0; i * CHUNK < all.length; i++) batch.set(col().doc(`c${i}`), { items: JSON.stringify(all.slice(i * CHUNK, (i + 1) * CHUNK)) });
  await batch.commit();
}
