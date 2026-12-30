/** Narrowing a catalog to the few products an invoice row can be: its words (rarer ones say more) and its price. */

const SKIP = /^(del|las|los|con|para|por|doc|docena|caja|paquete|bulto|und|unds|unidad)$/;

export const matchWords = (s: string) => [
  ...new Set(
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !SKIP.test(w))
      .map((w) => w.replace(/(es|s)$/, "")),
  ),
];

/** What the store sells at is about 1.7 times what it paid (measured on 410 products: 80% between 1.5 and 2.1). */
export const MARKUP = 1.71;
const near = (price: number, cost: number | null) => (cost && price > 0 ? Math.exp(-(Math.log(price / cost / MARKUP) ** 2) / (2 * 0.22 ** 2)) : 0);

type Item = { name: string; price: number; aliases?: string[] };

/** `rank(words, cost, n)`: the `n` products that best answer those words; with a cost, those priced as expected go first. */
export function ranker<T extends Item>(products: T[]) {
  const words = new Map(products.map((p) => [p, matchWords(`${p.name} ${p.aliases?.join(" ") ?? ""}`)]));
  const seen = new Map<string, number>();
  for (const list of words.values()) for (const w of list) seen.set(w, (seen.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(products.length / (1 + (seen.get(w) ?? 0)) + 1);
  return (wanted: string[], cost: number | null, n: number): T[] =>
    products
      .map((p) => {
        const mine = words.get(p)!;
        const found = wanted.reduce((s, w) => s + (mine.some((m) => m === w || (w.length > 3 && (m.startsWith(w.slice(0, 4)) || (m.length > 2 && w.startsWith(m))))) ? weight(w) : 0), 0);
        return { p, score: found * (cost ? 0.4 + near(p.price, cost) : 1) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, n)
      .map((x) => x.p);
}

/** The supplier's way of naming a product, worth remembering as another name of it; null when it adds no word. */
export function learnedName(descripcion: string, name: string): string | null {
  const own = matchWords(name);
  const said = descripcion
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    // Numbers are references, sizes and packaging, not a name.
    .filter((w) => w.length > 2 && !/\d/.test(w) && !SKIP.test(w));
  const fresh = said.some((w) => matchWords(w).some((m) => !own.includes(m)));
  return fresh ? said.slice(0, 5).join(" ") : null;
}
