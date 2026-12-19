import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, BusinessBranch } from "../types/businessBranch.types";
import { categoryName, InventoryProduct } from "./inventory.utils";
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
  /** The search that brought it in: the public page shows one block per search. */
  section?: string;
}
export type CountQty = Record<string, PerBranch<number>>;

export const MAX_COUNT_ITEMS = 500;
/** Unit per row, only for the rows where she picked another than the list's. */
export type CountUnits = Record<string, string>;

// The list being put together from the inventory, shared by everyone: one entry per real product.

export type DraftItem = {
  name: string;
  group: string;
  links: CountItem["links"];
  /** What she had searched when she added it: the public page shows one block per search. */
  section: string;
  added: string;
};
export type CountDraft = Record<string, DraftItem>;

/** The same key from either store, so a product added twice stays one. */
export const draftKey = (branch: BusinessBranch, code: string, twinCode?: string) => {
  const [a, b] = BUSINESS_BRANCHES;
  const codes: PerBranch<string> = { [branch]: code, [branch === a ? b : a]: twinCode };
  return codes[a] ? `${a}:${codes[a]}` : `${b}:${codes[b]}`;
};

export function draftEntry(
  branch: BusinessBranch,
  p: InventoryProduct,
  twin: InventoryProduct | null,
  search: string,
  added: string,
): [string, DraftItem] {
  const other = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const group = categoryName(branch, p.code.slice(0, 2));
  const links: CountItem["links"] = { [branch]: { code: p.code, name: p.name } };
  if (twin) links[other] = { code: twin.code, name: twin.name };
  return [draftKey(branch, p.code, twin?.code), { name: p.name, group, links, section: search.trim().toLowerCase() || group, added }];
}

/** The draft as the public list: blocks in the order they were started, by name inside, with today's figures. */
export function draftItems(
  draft: CountDraft,
  stockOf: (b: BusinessBranch, code: string) => number,
  paceOf: (b: BusinessBranch, code: string) => number,
): CountItem[] {
  const started: Record<string, string> = {};
  for (const i of Object.values(draft)) if (!started[i.section] || i.added < started[i.section]) started[i.section] = i.added;
  return Object.values(draft)
    .sort((x, y) => started[x.section].localeCompare(started[y.section]) || x.section.localeCompare(y.section) || x.name.localeCompare(y.name, "es", { numeric: true }))
    .map(({ name, group, links, section }, i) => {
      const item: CountItem = { id: String(i), name, group, links, stock: {}, pace: {}, section };
      for (const b of BUSINESS_BRANCHES) {
        if (!links[b]) continue;
        item.stock[b] = stockOf(b, links[b].code);
        item.pace[b] = Math.round(paceOf(b, links[b].code) * 10) / 10;
      }
      return item;
    });
}

/** A list's (and its order's) reference holds this much. */
export const MAX_NAME = 60;

/** "Agua oxigenada, Matizante y Ampolla": the default name, from what the list holds; what doesn't fit is counted. */
export function listName(sections: string[]): string {
  const names = sections.map((s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
  for (let n = names.length; n > 0; n--) {
    const rest = names.length - n;
    const parts = rest ? [...names.slice(0, n), `${rest} más`] : names;
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}` : parts[0];
    if (text.length <= MAX_NAME) return text;
  }
  return (names[0] ?? "").slice(0, MAX_NAME);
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
