import { BUSINESS_BRANCHES, BUSINESS_BRANCH_MAP, BusinessBranch } from "../types/businessBranch.types";
import type { ProductMemory } from "../types/productMemory.types";
import { fixName } from "./product-names";
import type { OrderBody, OrderLine } from "../validations/purchase-order.validations";

// ---- Quantities: "10", "10 paq", "6 doc" (what she writes in the notebook) ----

const UNIT_ALIASES: Record<string, string> = {
  paq: "paq", paquete: "paq", paquetes: "paq",
  doc: "doc", docena: "doc", docenas: "doc",
  bulto: "bulto", bultos: "bulto",
  und: "und", unidad: "und", unidades: "und", u: "und",
  resma: "resma", resmas: "resma", millar: "millar", millares: "millar", caja: "caja", cajas: "caja",
  rollo: "rollo", rollos: "rollo", par: "par", pares: "par", display: "display", displays: "display",
};
export const DEFAULT_UNIT = "paq";

// Whole words a unit can be shortened from ("uni", "unid", "pa" is ambiguous so it stays as typed).
const UNIT_WORDS: Record<string, string> = { unidad: "und", pieza: "und", paquete: "paq", docena: "doc", bulto: "bulto", resma: "resma", millar: "millar", caja: "caja", rollo: "rollo", par: "par", display: "display" };

/** The unit as the system knows it: "Uni", "unidad." and "u" all give "und"; unknown text stays (trimmed, lowercase). */
export function canonicalUnit(text: string): string {
  const t = text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[.\s]+/g, "");
  if (!t) return "";
  if (UNIT_ALIASES[t]) return UNIT_ALIASES[t];
  if (/^(pz|pza|pzas|piezas?)$/.test(t)) return "und";
  const hits = new Set(Object.entries(UNIT_WORDS).filter(([word]) => t.length >= 2 && word.startsWith(t)).map(([, unit]) => unit));
  return hits.size === 1 ? [...hits][0] : t;
}
export const UNIT_SUGGESTIONS = ["paq", "bulto", "doc", "resma", "millar", "caja", "display", "rollo", "par", "und"];

export function parseQty(text: string): { qty: number; unit?: string } | null {
  const m = text.trim().toLowerCase().replace(",", ".").match(/^(\d+(?:\.\d+)?)\s*([a-záéíóúñ]*)\.?$/);
  if (!m) return null;
  const qty = Number(m[1]);
  if (!(qty > 0)) return null;
  return { qty, unit: m[2] ? UNIT_ALIASES[m[2]] ?? m[2] : undefined };
}

export const formatQty = (qty: number, unit: string) => `${qty} ${unit}`.trim();

const PLURALS: Record<string, string> = { paq: "paquetes", bulto: "bultos", doc: "docenas", resma: "resmas", millar: "millares", caja: "cajas", display: "displays", rollo: "rollos", par: "pares", und: "und" };
const SINGULARS: Record<string, string> = { paq: "paquete", doc: "docena" };
const SELF_SIZED = ["und", "doc", "par", "millar"];

/** A quantity as it is said to the supplier: "1 caja", "2 displays de 24", "12 und". */
export function supplierQty(qty: number, unit: string, pieces?: number | null) {
  const word = qty === 1 ? (SINGULARS[unit] ?? unit) : (PLURALS[unit] ?? unit);
  const size = pieces && pieces > 1 && !SELF_SIZED.includes(unit) ? ` de ${pieces}` : "";
  return `${String(qty).replace(".", ",")} ${word}${size}`.trim();
}

// ---- Names: ADN descriptions end with the price code ("... P1", "... P3.5") ----

export const cleanName = (name: string) => name.replace(/\s+P\d+(?:[.,]\d+)?$/i, "").trim();

export const normalizeName = (name: string) =>
  cleanName(name).normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/** normalized name -> product, or null when two products share it (ambiguous). */
export function buildNameIndex<T extends { name: string }>(products: T[]): Map<string, T | null> {
  const index = new Map<string, T | null>();
  for (const p of products) {
    const key = normalizeName(p.name);
    index.set(key, index.has(key) ? null : p);
  }
  return index;
}

// ---- Lines ----

export const lineQty = (line: OrderLine) => BUSINESS_BRANCHES.reduce((sum, b) => sum + (line.qty[b] ?? 0), 0);

export function branchesOf(lines: OrderLine[]): BusinessBranch[] {
  return BUSINESS_BRANCHES.filter((b) => lines.some((l) => (l.qty[b] ?? 0) > 0));
}

type Product = { branch: BusinessBranch; code: string; name: string; group: string };

/** Puts `qty` of a product on its line (creating it), without touching other lines. */
export function setProductQty(
  lines: OrderLine[],
  p: Product,
  qty: number,
  unit: string | undefined,
  makeId: () => string,
): OrderLine[] {
  const i = lines.findIndex((l) => l.links[p.branch]?.code === p.code);
  if (i >= 0) {
    return lines.map((l, j) =>
      j === i ? { ...l, qty: { ...l.qty, [p.branch]: qty }, unit: unit ?? l.unit } : l,
    );
  }
  const line: OrderLine = {
    id: makeId(),
    description: p.name,
    group: p.group,
    links: { [p.branch]: { code: p.code, name: p.name } },
    qty: { [p.branch]: qty },
    unit: unit ?? DEFAULT_UNIT,
    note: "",
  };
  return [...lines, line];
}

/**
 * Orders the same product for one or both branches at once: the line (found by either branch's
 * code, or created) is linked to every product given, and a null quantity clears that branch.
 * A line left with nothing worth keeping is dropped.
 */
export function setProductQtys(
  lines: OrderLine[],
  entries: { p: Product; qty: number | null }[],
  unit: string | undefined,
  makeId: () => string,
): OrderLine[] {
  const hit = (l: OrderLine) => entries.some(({ p }) => l.links[p.branch]?.code === p.code);
  const found = lines.filter(hit);
  let line: OrderLine =
    found[0] ?? {
      id: makeId(), description: entries[0].p.name, group: entries[0].p.group,
      links: {}, qty: {}, unit: unit ?? DEFAULT_UNIT, note: "",
    };
  for (const other of found.slice(1)) line = mergeLines(line, other);
  const links = { ...line.links };
  const qty = { ...line.qty };
  for (const { p, qty: n } of entries) {
    links[p.branch] ??= { code: p.code, name: p.name };
    if (n) qty[p.branch] = n;
    else delete qty[p.branch];
  }
  const next: OrderLine = { ...line, links, qty, unit: unit ?? line.unit };
  const keep = lineQty(next) > 0 || next.cost != null || next.price != null || !!next.note;
  const at = found[0] ? lines.indexOf(found[0]) : lines.length;
  const rest = lines.filter((l) => !found.includes(l));
  const index = found[0] ? lines.slice(0, at).filter((l) => !found.includes(l)).length : rest.length;
  return keep ? [...rest.slice(0, index), next, ...rest.slice(index)] : rest;
}

/** Clears one branch's quantity; drops a line left with nothing worth keeping. */
export function clearProductQty(lines: OrderLine[], branch: BusinessBranch, code: string): OrderLine[] {
  return lines.flatMap((l) => {
    if (l.links[branch]?.code !== code) return [l];
    const qty = { ...l.qty };
    delete qty[branch];
    const next = { ...l, qty };
    const keep = lineQty(next) > 0 || next.cost != null || next.price != null || next.note;
    return keep ? [next] : [];
  });
}

export const piecesPerUnit = (l: OrderLine) => l.pieces_per_unit ?? (canonicalUnit(l.unit) === "doc" ? 12 : null);

const piecesOf = (l: OrderLine, qty: number): number | null => {
  if (qty === 0) return 0;
  const per = piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);
  return per ? qty * per : null;
};

/** Pieces ordered for a branch, when the unit says how many pieces it holds (a doc, "und", or pieces per unit set). */
export const orderedUnits = (l: OrderLine, branch: BusinessBranch): number | null => {
  const qty = l.qty[branch];
  return qty ? piecesOf(l, qty) : null;
};

/** True if some branch has a quantity but the unit doesn't say how many pieces that is (so it can't be discounted). */
export const piecesUnknown = (l: OrderLine) => BUSINESS_BRANCHES.some((b) => (l.qty[b] ?? 0) > 0 && orderedUnits(l, b) === null);

/** What really arrived on a line for a branch (order unit): the checked count, else what was ordered. */
export const arrivedQty = (l: OrderLine, branch: BusinessBranch) => l.received?.[branch] ?? l.qty[branch] ?? 0;

/** Pieces ADN should end up with for this line: what arrived if the goods are in, else what was ordered. */
export const expectedUnits = (l: OrderLine, branch: BusinessBranch, arrived: boolean): number | null =>
  !l.qty[branch] ? null : piecesOf(l, arrived ? arrivedQty(l, branch) : l.qty[branch]!);

/** Pieces the warehouse employee counted for a branch (null if not counted yet). */
export const countedUnits = (l: OrderLine, branch: BusinessBranch): number | null =>
  l.counted?.[branch] === undefined ? null : piecesOf(l, l.counted[branch]! + (l.merged?.[branch] ?? 0)) ?? l.counted[branch]! + (l.merged?.[branch] ?? 0);

/** True if what arrived differs from what was ordered in any branch. */
export const hasDifference = (l: OrderLine) =>
  BUSINESS_BRANCHES.some((b) => (l.qty[b] ?? 0) > 0 && l.received?.[b] !== undefined && l.received[b] !== l.qty[b]);

export const diffCount = (lines: OrderLine[]) => lines.filter(hasDifference).length;

/**
 * What can be loaded into ADN's reception note, by branch: a code and the pieces that arrived. A line that
 * arrived but lacks either goes to `problems` with the reason, so nothing is loaded on a guess.
 */
export function loadReadiness(lines: OrderLine[]) {
  const ready: { branch: BusinessBranch; code: string; name: string; pieces: number }[] = [];
  const problems: { branch: BusinessBranch; name: string; reason: string }[] = [];
  for (const b of BUSINESS_BRANCHES) {
    for (const l of lines) {
      if (!(l.qty[b] ?? 0) || arrivedQty(l, b) <= 0) continue;
      const name = cleanName(l.description);
      const link = l.links[b];
      const pieces = expectedUnits(l, b, true);
      if (!link) problems.push({ branch: b, name, reason: "no tiene código de esta tienda" });
      else if (pieces === null) problems.push({ branch: b, name, reason: `falta cuántas piezas trae cada ${l.unit}` });
      else ready.push({ branch: b, code: link.code, name, pieces });
    }
  }
  return { ready, problems };
}

/** What to load into the system (tab-separated, to paste into a sheet): what arrived, by branch. */
export function loadListText(lines: OrderLine[]): string {
  const sections: string[] = [];
  for (const b of BUSINESS_BRANCHES) {
    const rows: string[] = [];
    const unlinked: string[] = [];
    for (const l of lines) {
      const qty = arrivedQty(l, b);
      if (!(l.qty[b] ?? 0) || qty <= 0) continue;
      const link = l.links[b];
      if (!link) {
        unlinked.push(`${l.description} · ${qty} ${l.unit}`);
        continue;
      }
      const pieces = expectedUnits(l, b, true);
      const per = costPerPiece(l);
      // The price window of ADN takes the new price and the name with its "P" code: both ready to copy.
      const sells = l.price && l.price > 0 && l.price % 100 === 0 ? l.price : null;
      rows.push([link.code, cleanName(l.description || link.name), qty, l.unit, pieces ?? "", per != null ? Math.round(per * 100) / 100 : "", sells ?? "", sells ? fixName(link.name, ["D"], sells) : ""].join("\t"));
    }
    if (!rows.length && !unlinked.length) continue;
    const head = ["Código", "Descripción", "Cantidad", "Unidad", "Piezas", "Costo por pieza", "Precio de venta", "Nombre con su P"].join("\t");
    sections.push([BUSINESS_BRANCH_MAP[b].title, head, ...rows, ...(unlinked.length ? ["Sin código en esta sucursal:", ...unlinked] : [])].join("\n"));
  }
  return sections.join("\n\n");
}

export const costPerPiece = (l: OrderLine) => {
  const pieces = piecesPerUnit(l);
  return l.cost != null && pieces ? l.cost / pieces : null;
};

/** Cost of everything ordered; only counts lines that have a cost. */
export const orderTotal = (lines: OrderLine[]) =>
  lines.reduce((sum, l) => (l.cost == null ? sum : sum + l.cost * lineQty(l)), 0);

/** Lines grouped by block title, in order of first appearance. */
export function groupLines(lines: OrderLine[]): { group: string; lines: OrderLine[] }[] {
  const groups = new Map<string, OrderLine[]>();
  for (const l of lines) {
    const key = l.group.trim() || "Otros";
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups].map(([group, lines]) => ({ group, lines }));
}

/** What the supplier gets: no empty lines, and never costs or prices. */
export const sheetLines = (lines: OrderLine[]) => lines.filter((l) => lineQty(l) > 0);

const dateEs = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** The line's note as the supplier should read it: "Nuevo en Colón" is ours (create it in ADN), not theirs. */
export const supplierNote = (note: string) =>
  note.split(" · ").filter((n) => !/^Nuevo en (La Fría|Colón)( y (La Fría|Colón))?$/.test(n)).join(" · ");

/** Plain text for WhatsApp, in the notebook's style. */
export function orderToText(order: Pick<OrderBody, "ref" | "supplier" | "lines"> & { created_at: string }): string {
  const lines = sheetLines(order.lines);
  const branches = branchesOf(lines);
  const head = ["PEDIDO", order.ref && `#${order.ref}`, order.supplier && `- ${order.supplier}`, `- ${dateEs(order.created_at)}`]
    .filter(Boolean)
    .join(" ");
  const out = [head];
  for (const { group, lines: groupLines_ } of groupLines(lines)) {
    out.push("", group.toUpperCase());
    for (const l of groupLines_) {
      const qtys = branches.filter((b) => l.qty[b]);
      const text =
        branches.length > 1
          ? qtys.map((b) => `${BUSINESS_BRANCH_MAP[b].title}: ${formatQty(l.qty[b]!, l.unit)}`).join(" | ")
          : formatQty(l.qty[qtys[0]]!, l.unit);
      out.push(`- ${text} · ${cleanName(l.description)}${supplierNote(l.note) ? ` (${supplierNote(l.note)})` : ""}`);
    }
  }
  return out.join("\n");
}

type Twin = { code: string; name: string } | null | undefined;

const isPerStore = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** `keep` absorbs `other` (same product on two lines): keep's values win, gaps are filled. */
const mergeLines = (keep: OrderLine, other: OrderLine): OrderLine => {
  const line: Record<string, unknown> = { ...other, ...keep };
  // Everything kept per store (quantity, count, photo, recount…) keeps both stores' values.
  for (const [k, v] of Object.entries(other)) if (isPerStore(v) && isPerStore(line[k])) line[k] = { ...v, ...(line[k] as object) };
  // Two lines of the same store for one product (a card given a product already there): the amounts add up.
  for (const k of ["qty", "counted", "received"] as const) {
    for (const [b, n] of Object.entries(other[k] ?? {})) {
      const mine = keep[k]?.[b as BusinessBranch];
      if (mine !== undefined && n !== undefined) line[k] = { ...(line[k] as object), [b]: mine + n };
    }
  }
  return {
    ...(line as OrderLine),
    cost: keep.cost ?? other.cost,
    price: keep.price ?? other.price,
    pieces_per_unit: keep.pieces_per_unit ?? other.pieces_per_unit,
    note: [keep.note, other.note].filter((n, i, all) => n && all.indexOf(n) === i).join(" · "),
  };
};

/**
 * Links the same product across branches when its name is identical (and unique
 * in both catalogs), then merges lines that end up pointing at the same product
 * (added from both branches, or linked by hand to one already in the order).
 * Returns null when nothing changed.
 */
export function autoPair(lines: OrderLine[], index: Record<BusinessBranch, Map<string, Twin>>): OrderLine[] | null {
  let result = lines;
  for (const { id } of lines) {
    for (const [from, to] of [["la-fria", "colon"], ["colon", "la-fria"]] as const) {
      const cur = result.find((l) => l.id === id);
      const link = cur?.links[from];
      if (!cur || cur.pair_off || !link || cur.links[to]) continue;
      const key = normalizeName(link.name);
      const twin = index[to].get(key);
      if (index[from].get(key)?.code !== link.code || !twin) continue;
      const linked = { ...cur, links: { ...cur.links, [to]: { code: twin.code, name: twin.name } } };
      result = result.map((l) => (l.id === id ? linked : l));
    }
  }
  for (let again = true; again; ) {
    again = false;
    for (const keep of result) {
      const other = result.find(
        (o) => o.id !== keep.id && BUSINESS_BRANCHES.some((b) => keep.links[b] && o.links[b]?.code === keep.links[b]!.code),
      );
      if (other) {
        result = result.filter((l) => l.id !== other.id).map((l) => (l.id === keep.id ? mergeLines(keep, other) : l));
        again = true;
        break;
      }
    }
  }
  const same = result.length === lines.length && result.every((l, i) => l === lines[i]);
  return same ? null : result;
}

// ---- Several drafts at once ----

/** "branch:code" of each linked product that has a quantity (lines without quantity don't count). */
export const productKeys = (lines: OrderLine[]): string[] =>
  BUSINESS_BRANCHES.flatMap((b) => lines.filter((l) => l.qty[b] && l.links[b]).map((l) => `${b}:${l.links[b]!.code}`));

type DraftSummary = { id: string; ref: string; supplier: string; created_at: string; product_keys?: string[] };

/** What to call a draft in lists: its reference, else its supplier, else when it was started. */
export function draftLabel(d: Pick<DraftSummary, "ref" | "supplier" | "created_at">): string {
  if (d.ref) return `#${d.ref}`;
  if (d.supplier) return d.supplier;
  const t = new Date(d.created_at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `Borrador ${two(t.getDate())}/${two(t.getMonth() + 1)} ${two(t.getHours())}:${two(t.getMinutes())}`;
}

/** product key -> labels of the other drafts that already include it. */
export function buildDraftIndex(drafts: DraftSummary[], excludeId: string | undefined): Record<string, string[]> {
  const index: Record<string, string[]> = {};
  for (const d of drafts) {
    if (d.id === excludeId) continue;
    for (const key of d.product_keys ?? []) (index[key] ??= []).push(draftLabel(d));
  }
  return index;
}

/** The same product in the other branch: the one with an identical name, if both names are unique. */
export function twinOf<T extends { code: string; name: string }>(
  p: { code: string; name: string },
  ownIndex: Map<string, T | null>,
  otherIndex: Map<string, T | null>,
): T | null {
  const key = normalizeName(p.name);
  return ownIndex.get(key)?.code === p.code ? otherIndex.get(key) ?? null : null;
}

// ---- What the app remembers about each product (see ProductMemory) ----

export type MemoryLookup = (branch: BusinessBranch, code: string) => ProductMemory | undefined;

/** Stable key for a supplier's name, safe as a Firestore map key. */
export const supplierKey = (supplier: string) => normalizeName(supplier).replace(/ /g, "_");

/** Links remembered from earlier orders, for lines that still lack the other branch's product. */
export function applyMemoryLinks(lines: OrderLine[], memoryOf: MemoryLookup): OrderLine[] | null {
  let changed = false;
  const out = lines.map((l) => {
    if (l.pair_off) return l;
    let links = l.links;
    for (const [from, to] of [["la-fria", "colon"], ["colon", "la-fria"]] as const) {
      const a = links[from];
      if (!a || links[to]) continue;
      const known = memoryOf(from, a.code)?.link;
      if (known) links = { ...links, [to]: { code: known.code, name: known.name } };
    }
    if (links === l.links) return l;
    changed = true;
    return { ...l, links };
  });
  return changed ? out : null;
}

/**
 * Lines that are new in `next` start from what was remembered: pieces per bundle, the supplier's
 * name for it and its block, and its unit unless the caller chose one.
 */
export function applyMemoryDefaults(
  prev: OrderLine[],
  next: OrderLine[],
  memoryOf: MemoryLookup,
  unitChosen: boolean,
): OrderLine[] {
  const known = new Set(prev.map((l) => l.id));
  return next.map((l) => {
    if (known.has(l.id)) return l;
    const m = BUSINESS_BRANCHES.map((b) => (l.links[b] ? memoryOf(b, l.links[b]!.code) : undefined)).find(Boolean);
    if (!m) return l;
    return {
      ...l,
      description: m.description || l.description,
      group: m.group || l.group,
      unit: !unitChosen && m.unit ? m.unit : l.unit,
      pieces_per_unit: l.pieces_per_unit ?? m.pieces_per_unit,
    };
  });
}

export type CostSuggestion = {
  cost: number | null;
  pieces: number | null;
  supplier: string | null;
  at: string;
  /** False only when this order has a supplier and the suggestion comes from a different one. */
  sameSupplier: boolean;
};

/** The last cost (and bundle size) for this product: from this supplier if known, else from anyone. */
export function costSuggestion(m: ProductMemory | undefined, supplier: string): CostSuggestion | null {
  if (!m) return null;
  const key = supplierKey(supplier);
  const s = key ? m.by_supplier?.[key] : undefined;
  if (s && (s.cost != null || s.pieces_per_unit != null)) {
    return { cost: s.cost, pieces: s.pieces_per_unit, supplier: s.supplier, at: s.at, sameSupplier: true };
  }
  const l = m.last;
  if (l && (l.cost != null || l.pieces_per_unit != null)) {
    return { cost: l.cost, pieces: l.pieces_per_unit, supplier: l.supplier, at: l.at, sameSupplier: !key };
  }
  return null;
}

/** "hoy", "hace 3 días", "hace 2 sem", "hace 4 meses". */
export function ago(iso: string, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  if (days < 1) return "hoy";
  if (days < 14) return `hace ${days} ${days === 1 ? "día" : "días"}`;
  if (days < 60) return `hace ${Math.floor(days / 7)} sem`;
  return `hace ${Math.floor(days / 30)} meses`;
}

/** One name per supplier ("Mundial" = "mundial " = "MUNDIAL"): the first spelling given wins. */
export function uniqueSuppliers(names: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names.map((n) => n.trim())) {
    const key = supplierKey(name);
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "es"));
}

/** "Pedido - Mundial - 7 - 19-12-2026.pdf", without whatever is missing or a file name can't hold. */
export const orderFileName = (order: { supplier: string; ref: string; created_at: string }) =>
  ["Pedido", order.supplier, order.ref, dateEs(order.created_at).replaceAll("/", "-")]
    .map((part) => part.replace(/[\\/:*?"<>|]+/g, "-").trim())
    .filter(Boolean)
    .join(" - ") + ".pdf";

/**
 * What the order is about, for when she wrote no reference: the three kinds of product it has most of. Product names start
 * with the kind ("RELOJ …", "TINTE …"); short prefixes ("YJ", "IMP") are skipped. Never stored: it follows the lines.
 */
export function autoRef(lines: { description: string; links: Partial<Record<string, { name: string }>> }[]): string {
  const count = new Map<string, number>();
  for (const l of lines) {
    const name = Object.values(l.links)[0]?.name || l.description;
    const kind = name.toLowerCase().split(/\s+/).find((w) => /^\p{L}{4,}$/u.test(w));
    if (kind) count.set(kind, (count.get(kind) ?? 0) + 1);
  }
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w);
  return [top.slice(0, -1).join(", "), top.at(-1)].filter(Boolean).join(" y ").replace(/^./, (c) => c.toUpperCase());
}
