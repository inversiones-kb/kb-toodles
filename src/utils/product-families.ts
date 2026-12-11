// Product families: groups of products someone would reorder together (all "Foami 4 carta" colors, all
// "Lapiceros"...). The AI proposes them, a person confirms. Pure helpers: no database, no model call.

/** state: ai = proposed by the model, ok = confirmed by a person (never changed by the model), review = nobody could place it safely. */
export type FamilyEntry = { c: string; f: string | null; s: "ai" | "ok" | "review"; n?: string };
/** `group` is the bigger name its sibling families share ("Foami"), so they can be seen together. */
export type Family = { name: string; group: string; ok?: boolean };
export type Department = { families: Family[]; items: FamilyEntry[] };

/** What the model answers for one batch of products. */
export type FamilyAnswer = {
  familias?: { nombre?: string; grupo?: string; codigos?: string[] }[];
  por_revisar?: { codigo?: string; motivo?: string }[];
};

const clean = (s: unknown) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ").slice(0, 60) : "");
const key = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Turns one answer into entries. Nothing is lost or invented: a code the model did not return, returned
 * twice or that was not in the batch never becomes a silent assignment (missing -> review, repeated ->
 * the first family wins, unknown -> ignored). Family names that differ only in case or accents are one.
 */
export function applyAnswer(batch: { code: string }[], answer: FamilyAnswer, known: Family[]) {
  const wanted = new Set(batch.map((p) => p.code));
  const families = new Map(known.map((f) => [key(f.name), f]));
  const assigned = new Map<string, FamilyEntry>();

  for (const fam of answer.familias ?? []) {
    const name = clean(fam.nombre);
    const codes = (fam.codigos ?? []).filter((c) => typeof c === "string" && wanted.has(c) && !assigned.has(c));
    if (!name || !codes.length) continue;
    const existing = families.get(key(name));
    const family = existing ?? { name, group: clean(fam.grupo) || name };
    if (!existing) families.set(key(name), family);
    for (const c of codes) assigned.set(c, { c, f: family.name, s: "ai" });
  }
  for (const r of answer.por_revisar ?? []) {
    if (typeof r.codigo === "string" && wanted.has(r.codigo) && !assigned.has(r.codigo)) {
      assigned.set(r.codigo, { c: r.codigo, f: null, s: "review", n: clean(r.motivo) || "No se pudo ubicar con seguridad" });
    }
  }
  for (const p of batch) if (!assigned.has(p.code)) assigned.set(p.code, { c: p.code, f: null, s: "review", n: "La IA no lo ubicó" });

  return { entries: batch.map((p) => assigned.get(p.code)!), families: [...families.values()] };
}

/** Saved items plus new ones: what a person confirmed (ok) is never replaced by the model. */
export function mergeItems(saved: FamilyEntry[], incoming: FamilyEntry[]): FamilyEntry[] {
  const byCode = new Map(saved.map((e) => [e.c, e]));
  for (const e of incoming) if (byCode.get(e.c)?.s !== "ok") byCode.set(e.c, e);
  return [...byCode.values()];
}

/** Products in the order the model reads them: similar names together, so a family stays in one batch. */
export const byNameForBatches = <T extends { name: string }>(products: T[]) => {
  const sortKey = (name: string) => key(name.replace(/^IMP\s+/i, ""));
  return [...products].sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name)));
};

/** What the model answers when it reviews families: a better group for each, and which ones are the same article. */
export type ConsolidationAnswer = { familias?: { nombre?: string; grupo?: string; fusionar_en?: string | null }[] };

/**
 * Applies a review of the families. Only the model's own work changes: a family a person confirmed (or that holds a
 * confirmed product) keeps its name and group and is never merged away, though others may merge into it. A merge
 * into a family that does not exist, into itself, or into one that is itself merging is ignored (no chains).
 */
export function applyConsolidation(d: Department, answer: ConsolidationAnswer): Department {
  const byKey = new Map(d.families.map((f) => [key(f.name), f]));
  const locked = new Set(d.items.filter((e) => e.s === "ok").map((e) => e.f));
  const isLocked = (f: Family) => f.ok || locked.has(f.name);
  const target = new Map<string, string>(); // family name -> family it merges into
  const groups = new Map<string, string>();

  for (const a of answer.familias ?? []) {
    const f = byKey.get(key(clean(a.nombre)));
    if (!f || isLocked(f)) continue;
    const into = a.fusionar_en ? byKey.get(key(clean(a.fusionar_en))) : undefined;
    if (into && into !== f) target.set(f.name, into.name);
    const group = clean(a.grupo);
    if (group) groups.set(f.name, group);
  }
  for (const [from, to] of target) if (target.has(to)) target.delete(from);

  const families = d.families
    .filter((f) => !target.has(f.name))
    .map((f) => {
      const group = groups.get(f.name);
      return group ? { ...f, group } : f;
    });
  const items = d.items.map((e) => (e.f && e.s === "ai" && target.has(e.f) ? { ...e, f: target.get(e.f)! } : e));
  // A merged family brings its products into a family of another group: that family's group stays.
  return { families, items };
}
