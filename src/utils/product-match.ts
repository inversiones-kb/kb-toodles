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

/** A brand or reference says which family a row is; a word in more names than this says nothing of the kind. */
const RARE = 30;
const FAMILY_MOST = 10;
/** Who it is for: a product for someone else is not the row's. */
const FOR: [RegExp, string][] = [[/\bninas?\b/, "girl"], [/\bninos?\b/, "boy"], [/\b(dam|damas?|mujer)\b/, "woman"], [/\b(cab|caballeros?|hombres?)\b/, "man"]];
const forWhom = (s: string) => {
  const plain = s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return FOR.filter(([re]) => re.test(plain)).map(([, who]) => who);
};
const fits = (row: string[], name: string) => {
  const theirs = forWhom(name);
  return !row.length || !theirs.length || theirs.some((w) => row.includes(w));
};
const sizes = (s: string) => [...s.matchAll(/(\d+)-(\d+)/g)].map((x) => [Number(x[1]), Number(x[2])]);

/**
 * The suggestions of a row, completed on screen: drops what is for someone else ("niña" is never "dam") and, when the row
 * carries a rare word one of them has, shows every product of that word and kind, the row's size first. `search` is what
 * finds that family, for choosing several codes. Pure: it works on suggestions saved earlier and asks no model.
 */
export function familyOptions(text: string, options: { code: string; name: string }[], products: { code: string; name: string }[]) {
  const who = forWhom(text);
  const kept = options.filter((o) => fits(who, o.name));
  const base = kept.length ? kept : options;
  const names = products.map((p) => ({ p, words: matchWords(p.name) }));
  const count = (w: string) => names.filter((x) => x.words.includes(w)).length;
  const rare = matchWords(text)
    .filter((w) => !/\d/.test(w) && !forWhom(w).length)
    .map((w) => ({ w, n: count(w) }))
    .filter((x) => x.n > 1 && x.n <= RARE && base.some((o) => matchWords(o.name).includes(x.w)))
    .sort((a, b) => a.n - b.n)[0]?.w;
  if (!rare) return { options: base, search: null as string | null };
  const kinds = new Set(base.map((o) => matchWords(o.name)).filter((w) => w.includes(rare)).map((w) => w[0]));
  const wanted = sizes(text);
  const sized = (name: string) => wanted.length > 0 && sizes(name).some(([a, b]) => wanted.some(([c, d]) => a <= d && c <= b));
  const family = names.filter((x) => x.words.includes(rare) && kinds.has(x.words[0]) && fits(who, x.p.name)).map((x) => ({ code: x.p.code, name: x.p.name }));
  family.sort((a, b) => Number(sized(b.name)) - Number(sized(a.name)));
  const codes = new Set(family.map((f) => f.code));
  return {
    options: [...family, ...base.filter((o) => !codes.has(o.code))].slice(0, FAMILY_MOST),
    search: kinds.size === 1 ? `${[...kinds][0]} ${rare}` : rare,
  };
}
