import type { BusinessBranch } from "../types/businessBranch.types";
import { MAX_GROUPS, MAX_PER_GROUP } from "./suggestions";

// "Por pedir" for both stores: one row per product, with what each store has and needs.

export type Side<T> = { product: T; need: number; pace: number; season: number; score: number };
export type StoreRow<T> = { id: string; group: string; sides: Partial<Record<BusinessBranch, Side<T>>> };

const score = <T>(r: StoreRow<T>) => Object.values(r.sides).reduce((s, x) => s + (x?.score ?? 0), 0);

/** The few most important groups, each with its most important rows (same limits as for one store). */
export function groupRows<T extends { stock: number }>(rows: StoreRow<T>[]) {
  const byGroup = new Map<string, StoreRow<T>[]>();
  for (const r of rows) byGroup.set(r.group, [...(byGroup.get(r.group) ?? []), r]);
  const all = [...byGroup].map(([key, found]) => {
    const sorted = found.sort((a, b) => score(b) - score(a));
    const items = sorted.slice(0, MAX_PER_GROUP);
    return {
      key,
      items,
      rest: sorted.slice(MAX_PER_GROUP),
      out: items.filter((r) => Object.values(r.sides).some((s) => s!.need > 0 && s!.product.stock <= 0)).length,
      score: items.reduce((s, r) => s + score(r), 0),
    };
  });
  all.sort((a, b) => b.score - a.score);
  return { groups: all.slice(0, MAX_GROUPS), otherGroups: Math.max(0, all.length - MAX_GROUPS) };
}

/**
 * Pieces the other store could send instead of buying: what it has beyond its own sales for the same weeks
 * (and beyond its own fixed minimum). 0 when it is not worth moving (fewer than 2).
 */
export function transferable(need: number, giver: Side<{ stock: number }>, weeks: number, ownMin = 0): number {
  const keep = Math.max(ownMin, Math.ceil(giver.pace * giver.season * weeks));
  const spare = Math.floor(giver.product.stock - keep);
  const n = Math.min(need, spare);
  return n >= 2 ? n : 0;
}
