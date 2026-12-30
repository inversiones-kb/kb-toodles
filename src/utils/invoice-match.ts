import type { BusinessBranch } from "@/types/businessBranch.types";
import { canonicalUnit, piecesPerUnit } from "@/utils/orders.utils";
import type { OrderLine } from "@/validations/purchase-order.validations";

/** One row of a supplier's invoice, being matched to the order. */
export type InvoiceRow = {
  invoice: string;
  id: string;
  descripcion: string;
  /** Its place on the paper and the supplier's own code, so the store can find it. */
  row?: number;
  ref?: string;
  cantidad: number;
  unidad: string;
  /** Pieces in one unit of the row, when the invoice (or an earlier one) says so. */
  piezas: number | null;
  /** The whole row, in the invoice's currency. */
  total: number | null;
  /** The order line it is, or null. */
  line: string | null;
  /** The store's product for it, from memory, even when the order has no line yet. */
  product?: { code: string; name: string } | null;
  /** Unit price written on the paper when it does not give the row's total. */
  stated?: number | null;
  /** The order line it is, still without this store's code. */
  join?: string;
  /** Products it can be, for her to tap one; `ambiguous`: that text was several products before. */
  options?: { code: string; name: string }[];
  /** The row in the inventory's words, to search by. */
  search?: string;
  ambiguous?: boolean;
  /** "known": linked before with this supplier. "suggested": the model's guess, for her to confirm. */
  how: "known" | "suggested" | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export const rowPieces = (r: Pick<InvoiceRow, "unidad" | "piezas">) => {
  const unit = canonicalUnit(r.unidad) || "und";
  return r.piezas ?? (unit === "doc" ? 12 : unit === "und" ? 1 : null);
};
export const linePieces = (l: OrderLine) => piecesPerUnit(l) ?? (canonicalUnit(l.unit) === "und" ? 1 : null);

/**
 * What the invoice says about one order line (all its rows together), in the line's own unit: quantity, and cost of one
 * unit in pesos. `missing` = it cannot be turned into the line's unit until someone says how many pieces a unit holds.
 */
export function invoiced(line: OrderLine, rows: InvoiceRow[], pesos: number): { qty: number; cost: number | null } | { missing: "row" | "line" } {
  const per = linePieces(line);
  const total = rows.every((r) => r.total !== null) ? rows.reduce((n, r) => n + r.total!, 0) * pesos : null;
  const sameUnit = rows.every((r) => (canonicalUnit(r.unidad) || "und") === canonicalUnit(line.unit) && r.piezas === null);
  let qty: number;
  if (sameUnit) qty = rows.reduce((n, r) => n + r.cantidad, 0);
  else {
    if (rows.some((r) => rowPieces(r) === null)) return { missing: "row" };
    if (per === null) return { missing: "line" };
    qty = rows.reduce((n, r) => n + r.cantidad * rowPieces(r)!, 0) / per;
  }
  qty = r2(qty);
  return { qty, cost: total !== null && qty > 0 ? Math.round(total / qty) : null };
}

export type Conflict = { line: OrderLine; qty: number; cost: number | null; askQty: boolean; askCost: boolean; ordered: number };

/** Where the invoice and what she had on the order disagree (compared in the line's unit, so 1 docena = 12 unidades). */
export function conflictOf(line: OrderLine, branch: BusinessBranch, inv: { qty: number; cost: number | null }): Conflict {
  const ordered = line.ordered?.[branch] ?? line.qty[branch] ?? 0;
  return {
    line,
    ...inv,
    ordered,
    askQty: Math.abs(inv.qty - ordered) > 0.01,
    // Half a percent: rounding between currencies and units is not a price change.
    askCost: line.cost != null && line.cost > 0 && inv.cost !== null && Math.abs(inv.cost - line.cost) / line.cost > 0.005,
  };
}

/** A quantity as one says it: whole ones in their unit ("2 doc"); anything else in single units (half a dozen = "6 und"). */
export function sayQty(qty: number, unit: string, pieces: number | null): string {
  if (Math.abs(qty - Math.round(qty)) < 0.006) return `${Math.round(qty)} ${unit}`;
  return pieces ? `${Math.round(qty * pieces)} und` : `${r2(qty)} ${unit}`;
}

/**
 * The currency to believe. The model sometimes says dollars for a peso invoice, and every cost would be 3.600 times too
 * big: nothing this store buys costs 500 dollars a unit, so prices like that are pesos.
 */
export function currencyFor(said: string, unitPrices: (number | null)[]): "COP" | "USD" {
  if (/^(cop|peso)/i.test(said.trim())) return "COP";
  const known = unitPrices.filter((p): p is number => p !== null).sort((a, b) => a - b);
  return known.length && known[Math.floor(known.length / 2)] >= 500 ? "COP" : "USD";
}

/** What to type in the inventory search for an invoice row: its words without packaging ("Doc lentes nata." → "lentes nata"). */
export const searchWords = (descripcion: string) => descripcion.replace(/\b(doc|docenas?|und|unds?|unidades?|cajas?|paq|paquetes?|x\s?\d+)\b/gi, " ").replace(/[.,;:()*-]+/g, " ").replace(/\s+/g, " ").trim();

/** A page of the invoice she already confirmed, to look at again. */
export type ScannedPage = { url: string; pdf: boolean; rows: { id: string; descripcion: string; cantidad: number | null; unidad: string; piezas: number | null; product: string }[] };

/**
 * The row does not add up: neither its unit price times the quantity, nor times the single pieces (a price per piece on a
 * row sold by the dozen), gives its total. Returns the unit price as written, for her to say which is right.
 */
export function statedClash(cantidad: number | null, price: number | null, total: number | null, piezas: number | null): number | null {
  if (cantidad === null || price === null || total === null || !(total > 0)) return null;
  const near = (x: number) => Math.abs(x - total) <= total * 0.01;
  return near(cantidad * price) || (!!piezas && near(cantidad * piezas * price)) ? null : price;
}
