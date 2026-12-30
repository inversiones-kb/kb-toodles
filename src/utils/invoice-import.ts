import type { BusinessBranch } from "../types/businessBranch.types";
import type { OrderLine } from "../validations/purchase-order.validations";
import { categoryName } from "./inventory.utils";
import { canonicalUnit, normalizeName, supplierKey } from "./orders.utils";
import { priceCode, setPriceCode } from "./product-names";

// One-off route (December 2026): purchase invoices read from photos become ONE order per supplier, with both stores' quantities in it.

export type InvoiceLine = {
  id: string;
  cantidad: number | null;
  unidad: string | null;
  descripcion: string;
  precio_unitario: number | null;
  total_linea: number | null;
  /** The model was not sure of this line, and why. */
  dudoso?: boolean;
  nota?: string;
  /** She checked it (a doubt is answered by this). */
  revisada?: boolean;
  /** Rows of the invoice that are ONE product of ours share this id; "-" = kept apart on purpose; empty = the automatic rule (same text but the reference, same price). */
  grupo?: string | null;
  /** The product of the invoice's store, or null while nobody linked it. */
  link?: { code: string; name: string } | null;
  /** The other codes, when the row was several of ours. */
  also?: { code: string; name: string }[];
  /** Not in ADN yet. Its code is NOT chosen here: it is the next free one of its department at the moment it is created in ADN (see `nextCode`). */
  nuevo?: boolean;
  /** Name of a new product as it will be written in ADN (uppercase, at most 80 characters, ending with its price code). */
  nombre?: string | null;
  /** Department of a new product: the first two digits of its future code. */
  departamento?: string | null;
  /** Pieces in one unit of the invoice (a "docena" is 12 without writing it). */
  piezas?: number | null;
  /** Sale price of one piece, in COP. */
  precio_venta?: number | null;
  /** Linked product only, optional: the name it must take in ADN (empty = it keeps its own). */
  nombre_nuevo?: string | null;
};

export type InvoiceImport = {
  id: string;
  archivo: string;
  branch: BusinessBranch | null;
  proveedor: string;
  numero: string;
  fecha: string;
  moneda: string;
  lineas: InvoiceLine[];
  total_factura: number | null;
  comentarios: string;
  photo_path: string;
  photo_type: string;
  order_id?: string | null;
  /** Pesos per dollar of this invoice (dollar invoices only): drives the peso hints and the order's costs. Missing = DEFAULT_RATE; null = none. */
  tasa?: number | null;
};

export const DEFAULT_RATE = 3600;

/** The currency the invoice is written in: dollars unless it says pesos (the model wrote "COP", "pesos"...). */
export type InvoiceCurrency = "USD" | "COP";
export const currencyOf = (inv: Pick<InvoiceImport, "moneda">): InvoiceCurrency => (/^(cop|peso)/i.test((inv.moneda ?? "").trim()) ? "COP" : "USD");
/** Pesos per unit of the invoice's currency: 1 for a peso invoice; for dollars its own rate, or `fallback` when none was set (null = no rate known). */
export const pesosPer = (inv: Pick<InvoiceImport, "moneda" | "tasa">, fallback: number | null = DEFAULT_RATE): number | null =>
  currencyOf(inv) === "COP" ? 1 : inv.tasa === undefined ? fallback : inv.tasa;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Invoices without a unit price (owner rule 2026-12-18): it is the line's total over its quantity, and the unit is "und" unless written. */
export const unitPrice = (l: Pick<InvoiceLine, "cantidad" | "total_linea" | "precio_unitario">): number | null =>
  l.precio_unitario ?? (l.cantidad && l.total_linea != null ? l.total_linea / l.cantidad : null);
export const lineUnit = (l: Pick<InvoiceLine, "unidad">) => canonicalUnit(l.unidad ?? "") || "und";

/** What does not add up in an invoice: sums and line maths, the numbers the model could not read. */
export function invoiceIssues(inv: Pick<InvoiceImport, "lineas" | "total_factura">): string[] {
  const issues: string[] = [];
  let sum = 0;
  inv.lineas.forEach((l, i) => {
    if (l.total_linea == null) issues.push(`Línea ${i + 1}: sin total`);
    else sum += l.total_linea;
    // Only a written price can disagree with the total: an empty one is derived from it.
    if (l.cantidad != null && l.precio_unitario != null && l.total_linea != null && Math.abs(l.cantidad * l.precio_unitario - l.total_linea) > 0.5)
      issues.push(`Línea ${i + 1}: ${l.cantidad} × ${l.precio_unitario} = ${r2(l.cantidad * l.precio_unitario)}, dice ${l.total_linea}`);
  });
  if (inv.total_factura == null) issues.push("No se leyó el total de la factura");
  else if (Math.abs(sum - inv.total_factura) > 0.5) issues.push(`Las líneas suman ${r2(sum)} y la factura dice ${inv.total_factura}`);
  return issues;
}

/** Where a line stands: needs a look (doubt not yet answered), needs a product, or done. */
export function lineState(l: InvoiceLine): "doubt" | "unlinked" | "done" {
  if (l.dudoso && !l.revisada) return "doubt";
  return l.link || (l.nuevo && l.departamento && l.nombre?.trim() && l.precio_venta && l.precio_venta > 0) ? "done" : "unlinked";
}

export const ADN_NAME_MAX = 80;

/** The ADN name of a new product: uppercase, single spaces, and its trailing "P" code following the sale price (when there is one); never past 80 characters. */
export function adnName(name: string, salePrice: number | null | undefined): string {
  const base = name.toUpperCase().replace(/\s+/g, " ").trim();
  if (!base || !salePrice || salePrice <= 0) return base.slice(0, ADN_NAME_MAX);
  const code = priceCode(salePrice);
  const withCode = setPriceCode(base, salePrice).name;
  if (withCode.length <= ADN_NAME_MAX) return withCode;
  // too long: cut the words, never the code
  return `${setPriceCode(base, salePrice).how === "added" ? base : base.replace(/ P\d+(?:\.\d+)?$/, "")}`.slice(0, ADN_NAME_MAX - code.length - 1).trim() + " " + code;
}

/** The supplier's own reference at the start of a description ("26003 Blusa DAMA ..." -> "Blusa DAMA ..."). Short numbers like "12" are not references. */
export function stripReference(desc: string): string {
  const t = desc.trim().split(/\s+/);
  return t.length > 1 && /^[A-Za-z]{0,4}\d[A-Za-z0-9-]{2,}$/.test(t[0]) ? t.slice(1).join(" ") : desc.trim();
}
export const referenceOf = (desc: string): string => (stripReference(desc) === desc.trim() ? "" : desc.trim().split(/\s+/)[0]);

/** Rows that are one product of ours: the ones she joined by hand (`grupo`), plus the ones that differ only by the supplier's reference and share the price and unit (suggested automatically, unless she separated them). Groups of 2 or more, in invoice order. */
export function refGroups(lineas: InvoiceLine[]): InvoiceLine[][] {
  const by = new Map<string, InvoiceLine[]>();
  for (const l of lineas) {
    let key = "";
    if (l.grupo === "-") continue;
    if (l.grupo) key = `g:${l.grupo}`;
    else if (referenceOf(l.descripcion)) {
      const p = unitPrice(l);
      key = `a:${normalizeName(stripReference(l.descripcion))}|${p == null ? "" : r2(p)}|${lineUnit(l)}`;
    } else continue;
    by.set(key, [...(by.get(key) ?? []), l]);
  }
  return [...by.values()].filter((g) => g.length > 1);
}

/** The code in another store of a linked product, with its name there; null when it cannot be told. */
export type Twin = (from: BusinessBranch, code: string, name: string, to: BusinessBranch) => { code: string; name: string } | null;

/**
 * What a line would be if it were answered like the same line of the supplier's invoice in the other store (they almost always carry the same products):
 * same supplier reference, or else same text without the reference, same unit price and unit. Only when that is unambiguous; null otherwise.
 * A new product copies its name, department and sale price; a linked one needs its twin code in this store.
 */
export function suggestResolution(l: InvoiceLine, branch: BusinessBranch, siblings: InvoiceImport[], twin: Twin): Partial<InvoiceLine> | null {
  if (l.link || l.nuevo) return null;
  const ref = referenceOf(l.descripcion);
  const price = unitPrice(l);
  const textKey = (x: InvoiceLine) => `${normalizeName(stripReference(x.descripcion))}|${unitPrice(x) == null ? "" : r2(unitPrice(x)!)}|${lineUnit(x)}`;
  const answered = siblings.flatMap((s) => (s.branch && s.branch !== branch ? s.lineas.filter((x) => x.link || (x.nuevo && x.nombre?.trim())).map((x) => ({ x, from: s.branch! })) : []));
  const byRef = ref ? answered.filter(({ x }) => referenceOf(x.descripcion) === ref) : [];
  const pool = byRef.length ? byRef : price == null ? [] : answered.filter(({ x }) => textKey(x) === textKey(l));
  const out = new Map<string, Partial<InvoiceLine>>();
  for (const { x, from } of pool) {
    if (x.link) {
      const t = twin(from, x.link.code, x.link.name, branch);
      if (!t) return null;
      out.set(`L${t.code}`, { link: { code: t.code, name: t.name }, nuevo: false, precio_venta: x.precio_venta ?? null });
    } else out.set(`N${x.nombre}|${x.departamento}|${x.precio_venta}`, { nuevo: true, nombre: x.nombre, departamento: x.departamento ?? null, precio_venta: x.precio_venta ?? null });
  }
  return out.size === 1 ? [...out.values()][0] : null;
}

export const supplierGroup = (proveedor: string) => supplierKey(proveedor.replace(/\(.*?\)/g, "")) || "sin_proveedor";

/**
 * The order lines of one supplier's invoices. A line of one store joins the other store's line when both name the same thing in the
 * same unit (the invoice text, not the ADN name); anything else stays on its own line.
 */
export function orderLinesOf(invoices: InvoiceImport[], rate: number | null, newId: () => string): OrderLine[] {
  const out: OrderLine[] = [];
  const open = new Map<string, OrderLine>();
  const mine = new Map<string, OrderLine>();
  for (const inv of invoices) {
    const branch = inv.branch;
    if (!branch) continue;
    const perUnit = pesosPer(inv, rate);
    for (const l of inv.lineas) {
      if (!l.cantidad || l.cantidad <= 0) continue;
      const unit = lineUnit(l);
      const price = unitPrice(l);
      const key = `${normalizeName(l.descripcion)}|${unit}`;
      const ref = referenceOf(l.descripcion);
      const note = [`Factura ${inv.numero || "s/n"}`,ref ? `ref ${ref}` : "", price != null ? `${currencyOf(inv)} ${r2(price)}/${unit}` : "", l.nuevo ? `PRODUCTO NUEVO${l.departamento ? ` · depto ${l.departamento}` : ""}` : "", l.nota ?? ""].filter(Boolean).join(" · ").slice(0, 200);
      // Same product of ours in the same store (a linked code, or the same new name): the quantities add up, supplier references only go to the note.
      const name = l.link ? "" : l.nuevo && l.nombre?.trim() ? normalizeName(l.nombre) : "";
      const pk = l.link ? `${branch}|${l.link.code}|${unit}` : name ? `${branch}|new|${name}|${l.departamento ?? ""}|${l.precio_venta ?? ""}|${unit}` : "";
      const same = pk ? mine.get(pk) : undefined;
      if (same) {
        const before = Object.values(same.qty).reduce((a, b) => a + (b ?? 0), 0);
        const cost = price != null && perUnit ? Math.round(price * perUnit) : null;
        if (same.cost != null && cost != null) same.cost = Math.round((same.cost * before + cost * l.cantidad) / (before + l.cantidad));
        same.qty[branch] = (same.qty[branch] ?? 0) + l.cantidad;
        const ref = referenceOf(l.descripcion);
        if (ref) same.note = `${same.note} + ${ref}`.slice(0, 200);
        continue;
      }
      const join = open.get(key);
      if (join && !join.qty[branch]) {
        join.qty[branch] = l.cantidad;
        if (pk) mine.set(pk, join);
        if (l.link) join.links[branch] = l.link;
        join.note = `${join.note} | ${note}`.slice(0, 200);
        continue;
      }
      const line: OrderLine = {
        id: newId(),
        description: (l.link ? l.nombre_nuevo?.trim() || l.link.name : l.nuevo && l.nombre?.trim() ? l.nombre : l.descripcion).slice(0, 200),
        group: l.nuevo && l.departamento ? categoryName(branch, l.departamento) : "",
        links: l.link ? { [branch]: l.link } : {},
        qty: { [branch]: l.cantidad },
        unit,
        pieces_per_unit: unit === "und" ? null : (l.piezas ?? (unit === "doc" ? 12 : null)),
        cost: price != null && perUnit ? Math.round(price * perUnit) : null,
        price: l.precio_venta ?? null,
        note,
      };
      out.push(line);
      open.set(key, line);
      if (pk) mine.set(pk, line);
    }
  }
  return out;
}

const words = (d: string) => new Set(normalizeName(stripReference(d)).split(/[^\p{L}\p{N}]+/u).map((w) => w.replace(/S$/i, "")).filter((w) => w.length > 2 && !/^(set|peque[ñn][oa]|grande|median[oa])$/i.test(w)));

/** The rows of the OTHER store's invoices of the same supplier that read like this one (best first): what was done with them there. */
export function otherStoreLines(l: InvoiceLine, branch: BusinessBranch, invoices: Pick<InvoiceImport, "branch" | "proveedor" | "lineas">[], supplier: string): InvoiceLine[] {
  const mine = words(l.descripcion);
  const group = supplierGroup(supplier);
  return invoices
    .filter((i) => i.branch && i.branch !== branch && supplierGroup(i.proveedor) === group)
    .flatMap((i) => i.lineas)
    .filter((x) => x.link || (x.nuevo && x.nombre?.trim()))
    .map((x) => {
      const theirs = words(x.descripcion);
      const same = [...mine].filter((w) => theirs.has(w)).length;
      const cost = unitPrice(l) != null && unitPrice(l) === unitPrice(x) ? 0.1 : 0;
      return { x, score: same ? (2 * same) / (mine.size + theirs.size) + cost : 0 };
    })
    .filter((m) => m.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((m) => m.x);
}

/**
 * Adds one store's lines to an order that already has the other store's. Two lines become one only when the products are
 * linked and unit, pieces, cost and price agree; anything else stays on its own line, so no figure changes.
 */
export function joinStores(base: OrderLine[], extra: OrderLine[], paired: (colon: string, laFria: string) => boolean): OrderLine[] {
  const out = base.map((l) => ({ ...l, qty: { ...l.qty }, links: { ...l.links } }));
  for (const line of extra) {
    const branch = (Object.keys(line.qty) as BusinessBranch[])[0];
    const other: BusinessBranch = branch === "colon" ? "la-fria" : "colon";
    const mine = line.links[branch];
    const twin = mine
      ? out.find((l) => {
          const theirs = l.links[other];
          if (!theirs || l.qty[branch] || l.unit !== line.unit) return false;
          if (l.pieces_per_unit !== line.pieces_per_unit || l.cost !== line.cost || l.price !== line.price) return false;
          return branch === "colon" ? paired(mine.code, theirs.code) : paired(theirs.code, mine.code);
        })
      : undefined;
    if (!twin) {
      out.push(line);
      continue;
    }
    twin.qty[branch] = line.qty[branch];
    twin.links[branch] = mine;
    twin.note = `${twin.note} | ${line.note}`.slice(0, 200);
  }
  return out;
}
