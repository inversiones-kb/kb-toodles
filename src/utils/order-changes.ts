import type { BusinessBranch } from "../types/businessBranch.types";
import type { OrderLine } from "../validations/purchase-order.validations";
import { canonicalUnit } from "./orders.utils";

// What the assistant may do to a draft, as small changes applied on top of the order as it is when she
// confirms (not a copy of the whole order, so nothing she edited meanwhile is lost).

export type OrderChange =
  | {
      action: "set";
      lineId: string;
      branch: BusinessBranch;
      code?: string;
      name: string;
      group: string;
      qty?: number;
      unit: string;
      piecesPerUnit?: number | null;
      cost?: number | null;
      /** A product not in ADN yet: its code is reserved when she confirms. */
      newProduct?: boolean;
    }
  | { action: "remove"; lineId: string; branch?: BusinessBranch };

export function applyChanges(lines: OrderLine[], changes: OrderChange[]): OrderLine[] {
  let result = lines;
  for (const c of changes) {
    if (c.action === "remove") {
      result = result.flatMap((l) => {
        if (l.id !== c.lineId) return [l];
        const qty = { ...l.qty };
        if (c.branch) delete qty[c.branch];
        return c.branch && Object.keys(qty).length ? [{ ...l, qty }] : [];
      });
      continue;
    }
    const link = c.code ? { code: c.code, name: c.name } : undefined;
    const at = result.findIndex((l) => l.id === c.lineId || (!!c.code && l.links[c.branch]?.code === c.code));
    const old: OrderLine = result[at] ?? { id: c.lineId, description: c.name, group: c.group, links: {}, qty: {}, unit: c.unit, note: c.newProduct ? `Producto nuevo: código ${c.code} reservado. Cárgalo en ADN con ese código.` : "" };
    // A cost and a bundle size belong to one unit: they don't carry over to another.
    const sameUnit = canonicalUnit(old.unit) === canonicalUnit(c.unit);
    const next: OrderLine = {
      ...old,
      links: link && !old.links[c.branch] ? { ...old.links, [c.branch]: link } : old.links,
      qty: c.qty ? { ...old.qty, [c.branch]: c.qty } : old.qty,
      unit: c.unit,
      // Never undefined: Firestore rejects it.
      pieces_per_unit: c.piecesPerUnit ?? (sameUnit ? old.pieces_per_unit : null) ?? null,
      cost: c.cost !== undefined ? c.cost : ((sameUnit ? old.cost : null) ?? null),
    };
    result = at >= 0 ? result.map((l, i) => (i === at ? next : l)) : [...result, next];
  }
  return result;
}

/** The pieces past purchases came in multiples of (60, 48, 36, 24 or 12), or null if they don't say. */
export function usualLot(quantities: number[]): number | null {
  if (quantities.length < 3) return null;
  return [60, 48, 36, 24, 12].find((m) => quantities.filter((q) => q % m === 0).length >= quantities.length * 0.75) ?? null;
}

export type KnownUnit = { unit: string; pieces: number | null };

export type Quantity = { qty: number; unit: string; piecesPerUnit: number | null; /** What a cost said per piece is multiplied by. */ costFactor: number };

/**
 * The quantity as it goes on the order. Pieces are turned into bundles only when that comes out exact, so
 * the amount she asked for never changes. Null: she gave a bare number and nothing says what it counts.
 */
export function resolveQuantity(qty: number, said: string | undefined, known: KnownUnit | null, lot: number | null): Quantity | null {
  const unit = said ? canonicalUnit(said) : "";
  const as = (n: number, u: string, per: number | null = null, costFactor = 1): Quantity => ({ qty: n, unit: u, piecesPerUnit: per, costFactor });
  if (!unit) return known ? as(qty, known.unit, known.pieces) : null;
  if (unit !== "und") return as(qty, unit, known && canonicalUnit(known.unit) === unit ? known.pieces : null);
  const pack =
    known && canonicalUnit(known.unit) !== "und"
      ? { unit: known.unit, pieces: known.pieces ?? (canonicalUnit(known.unit) === "doc" ? 12 : null) }
      : !known && lot
        ? { unit: "doc", pieces: 12 }
        : null;
  return pack?.pieces && qty % pack.pieces === 0 ? as(qty / pack.pieces, pack.unit, pack.unit === "doc" ? null : pack.pieces, pack.pieces) : as(qty, "und");
}
