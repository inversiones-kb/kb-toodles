import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "../types/businessBranch.types";
import { categoryName, filterInventory, InventoryProduct } from "./inventory.utils";
import { UNIT_SUGGESTIONS } from "./orders.utils";

// A "count list": products the store administrator fills with how much to order, through a public link.

export type PerBranch<T> = Partial<Record<BusinessBranch, T>>;
export interface CountItem {
  id: string;
  name: string;
  group: string;
  links: PerBranch<{ code: string; name: string }>;
  stock: PerBranch<number>;
  /** Units sold per week. */
  pace: PerBranch<number>;
  /** Pieces per pack already known from sent orders, by unit. */
  packs?: Record<string, number>;
}
export type CountQty = Record<string, PerBranch<number>>;

export const MAX_COUNT_ITEMS = 300;
/** Unit per row, only for the rows where she picked another than the list's. */
export type CountUnits = Record<string, string>;

/**
 * Every product of either store matching any of the comma-separated searches, one row per real product
 * (`twinFor` gives the other store's one). Stock and pace come from the caller's data.
 */
export function buildCountItems(
  branch: BusinessBranch,
  search: string,
  own: InventoryProduct[],
  other: InventoryProduct[],
  twinFor: (p: InventoryProduct) => InventoryProduct | null,
  paceOf: (b: BusinessBranch, code: string) => number,
): CountItem[] {
  const otherBranch = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const terms = search.split(",").map((t) => t.trim()).filter(Boolean);
  const match = (list: InventoryProduct[]) =>
    new Set(terms.flatMap((t) => filterInventory(list, { search: t, category: "", maxStock: null })));
  const mine = match(own);
  const theirs = match(other);
  const rows: { a?: InventoryProduct; b?: InventoryProduct }[] = [];
  const used = new Set<string>();
  for (const a of own) {
    const b = twinFor(a) ?? undefined;
    if (!mine.has(a) && !(b && theirs.has(b))) continue;
    if (b) used.add(b.code);
    rows.push({ a, b });
  }
  for (const b of theirs) if (!used.has(b.code)) rows.push({ b });

  return rows
    .sort((x, y) => (x.a ?? x.b)!.name.localeCompare((y.a ?? y.b)!.name, "es", { numeric: true }))
    .map(({ a, b }, i) => {
      const item: CountItem = { id: String(i), name: (a ?? b)!.name, group: categoryName(branch, (a ?? b)!.code.slice(0, 2)), links: {}, stock: {}, pace: {} };
      for (const [key, p] of [[branch, a], [otherBranch, b]] as const) {
        if (!p) continue;
        item.links[key] = { code: p.code, name: p.name };
        item.stock[key] = p.stock;
        item.pace[key] = Math.round(paceOf(key, p.code) * 10) / 10;
      }
      return item;
    });
}

/** What comes from the public page: only known rows and stores, only positive numbers. A store
 * that doesn't sell the product yet may still order it. */
export function cleanQty(items: CountItem[], qty: CountQty): CountQty {
  const out: CountQty = {};
  for (const item of items) {
    for (const b of BUSINESS_BRANCHES) {
      const n = qty[item.id]?.[b];
      if (typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1_000_000) (out[item.id] ??= {})[b] = n;
    }
  }
  return out;
}

/** Only known rows and units. */
export function cleanUnits(items: CountItem[], units: CountUnits): CountUnits {
  return Object.fromEntries(items.flatMap((i) => (UNIT_SUGGESTIONS.includes(units[i.id]) ? [[i.id, units[i.id]]] : [])));
}

/** Units whose size needs no asking. */
export const FIXED_PIECES: Record<string, number> = { und: 1, par: 2, doc: 12, millar: 1000 };

/** Pieces per pack she typed: only known rows, whole positive numbers. */
export function cleanPieces(items: CountItem[], pieces: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    items.flatMap((i) => (Number.isInteger(pieces[i.id]) && pieces[i.id] > 0 && pieces[i.id] <= 1_000_000 ? [[i.id, pieces[i.id]]] : [])),
  );
}

/** The order lines of what was filled; rows left empty are not ordered. */
export function countOrderLines(items: CountItem[], qty: CountQty, unit: string, newId: () => string, units: CountUnits = {}, pieces: Record<string, number> = {}) {
  return items
    .filter((i) => qty[i.id])
    .map((i) => {
      const fresh = BUSINESS_BRANCHES.filter((b) => qty[i.id][b] && !i.links[b]).map((b) => BUSINESS_BRANCH_MAP[b].title);
      const u = units[i.id] ?? unit;
      const per = FIXED_PIECES[u] ? undefined : (pieces[i.id] ?? i.packs?.[u]);
      return { id: newId(), description: i.name, group: i.group, links: i.links, qty: qty[i.id], unit: u, ...(per ? { pieces_per_unit: per } : {}), note: fresh.length ? `Nuevo en ${fresh.join(" y ")}` : "" };
    });
}

/** Names without the words nearly all of them share ("TINTE LISSIA"), so what tells them apart reads first. */
export function shortNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  for (const n of names) for (const w of new Set(n.split(/\s+/))) seen.set(w, (seen.get(w) ?? 0) + 1);
  return names.map((n) => (names.length < 2 ? n : n.split(/\s+/).filter((w) => seen.get(w)! < names.length * 0.8).join(" ") || n));
}
