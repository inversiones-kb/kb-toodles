import type { Department } from "@/utils/product-families";

// Products that look filed in the wrong family: the name says "ciclismo" but the family is "Lentes deportivos" while a
// family "Lentes de ciclismo" exists (in this store or in the other one). Cheap and checkable by eye: it only proposes,
// a person decides on the review page.

export type Placement = { family: string; group: string };
/** `pareja`: the same product sits in a different group in the other store. `nombre`: its name says another family of this store. */
export type MisplacedCase = { code: string; name: string; dept: string; from: Placement | null; to: Placement; reason: "pareja" | "nombre" };

const STOP = new Set(["de", "del", "la", "el", "los", "las", "y", "para", "con", "sin", "en", "por", "a", "al"]);
/** Words that carry meaning (3+ letters; sizes and codes like "3d", "x4", "p20" do not), with plural and final "e" removed so lente/lentes meet. */
export const tokens = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => /[a-z]{3,}/.test(w) && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(es|s)$/, "") : w))
    .map((w) => (w.length > 4 ? w.replace(/[aeo]$/, "") : w));

/** Share of the family name's words found in the product name (1 = all of them). */
const cover = (name: Set<string>, family: string[]) => (family.length ? family.filter((t) => name.has(t)).length / family.length : 0);

/**
 * `depts`: this store's departments. `known`: every family (name + group) of both stores, which is where the
 * suggestions come from. Confirmed products (state "ok") are never flagged.
 */
export function findMisplaced(products: { code: string; name: string }[], depts: Record<string, Department>, known: Placement[]): MisplacedCase[] {
  const names = new Map(products.map((p) => [p.code, p.name]));
  const catalog = new Map<string, { placement: Placement; words: string[] }>();
  for (const k of known) if (!catalog.has(k.family.toLowerCase())) catalog.set(k.family.toLowerCase(), { placement: k, words: tokens(k.family) });
  const out: MisplacedCase[] = [];

  for (const [dept, d] of Object.entries(depts)) {
    const groupOf = new Map(d.families.map((f) => [f.name, f.group]));
    for (const e of d.items) {
      const name = names.get(e.c);
      if (!name || e.s === "ok" || !e.f) continue; // unplaced ones are handled in Grupos > Por revisar
      const words = new Set(tokens(name));
      const nowFamily = e.f ?? "";
      const now = catalog.get(nowFamily.toLowerCase())?.words ?? tokens(nowFamily);
      const nowCover = Math.max(cover(words, now), cover(words, tokens(groupOf.get(nowFamily) ?? "")));
      if (nowCover >= 0.75) continue; // its own family already says (almost) everything its name says

      let best: { placement: Placement; score: number } | null = null;
      for (const { placement, words: fw } of catalog.values()) {
        if (placement.family.toLowerCase() === nowFamily.toLowerCase() || placement.group.toLowerCase() === (groupOf.get(nowFamily) ?? "").toLowerCase()) continue;
        // Every word of the family must be in the name, and the family needs a word of its own (not just "lente").
        const specific = fw.filter((t) => t.length >= 4 && !tokens(nowFamily).includes(t));
        if (fw.length < 2 || cover(words, fw) < 1 || !specific.length) continue;
        const score = fw.length;
        if (!best || score > best.score) best = { placement, score };
      }
      if (best) out.push({ code: e.c, name, dept, from: e.f ? { family: e.f, group: groupOf.get(e.f) ?? "" } : null, to: best.placement, reason: "nombre" });
    }
  }
  return out;
}

const sameGroup = (a: string, b: string) => {
  const x = tokens(a).sort().join(" ");
  const y = tokens(b).sort().join(" ");
  return x === y || !x || !y;
};

/**
 * The most reliable signal: a product linked across stores that sits in different groups in each. `pairs` are
 * [code here, code there]; the suggestion is where the other store has it, and the person says which store is right.
 */
export function findLinkedMismatches(products: { code: string; name: string }[], here: Record<string, Department>, there: Record<string, Department>, pairs: [string, string][]): MisplacedCase[] {
  const place = (depts: Record<string, Department>) => {
    const m = new Map<string, { placement: Placement; dept: string; confirmed: boolean }>();
    for (const [dept, d] of Object.entries(depts)) {
      const groupOf = new Map(d.families.map((f) => [f.name, f.group]));
      for (const e of d.items) if (e.f) m.set(e.c, { placement: { family: e.f, group: groupOf.get(e.f) ?? "" }, dept, confirmed: e.s === "ok" });
    }
    return m;
  };
  const mine = place(here);
  const theirs = place(there);
  const names = new Map(products.map((p) => [p.code, p.name]));
  const out: MisplacedCase[] = [];
  for (const [a, b] of pairs) {
    const x = mine.get(a);
    const y = theirs.get(b);
    if (!x || !y || x.confirmed || !names.has(a) || sameGroup(x.placement.group, y.placement.group)) continue;
    out.push({ code: a, name: names.get(a)!, dept: x.dept, from: x.placement, to: y.placement, reason: "pareja" });
  }
  return out;
}

export type RegroupCase = { dept: string; family: string; from: string; to: string; count: number };

/**
 * A family whose own name contains another known group's whole name, while its current group's name is not in it:
 * "Lentes ciclismo" sitting in "Lentes deportivos" although a group "Lentes de ciclismo" exists. Moves the whole family.
 */
export function findFamilyGroupMismatches(depts: Record<string, Department>, groups: string[]): RegroupCase[] {
  const known = [...new Map(groups.map((g) => [g.toLowerCase(), g])).values()].map((g) => ({ name: g, words: tokens(g) })).filter((g) => g.words.length >= 2);
  const out: RegroupCase[] = [];
  for (const [dept, d] of Object.entries(depts)) {
    for (const f of d.families) {
      if (f.ok) continue;
      const words = new Set(tokens(f.name));
      const inName = (ws: string[]) => ws.length > 0 && ws.every((w) => words.has(w));
      if (inName(tokens(f.group))) continue;
      let best: { name: string; size: number } | null = null;
      for (const g of known) if (g.name.toLowerCase() !== f.group.toLowerCase() && inName(g.words) && (!best || g.words.length > best.size)) best = { name: g.name, size: g.words.length };
      if (best) out.push({ dept, family: f.name, from: f.group, to: best.name, count: d.items.filter((e) => e.f === f.name).length });
    }
  }
  return out;
}
