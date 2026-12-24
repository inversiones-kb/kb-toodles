import assert from "node:assert/strict";
import { test } from "node:test";
import { currencyOf, pesosPer, suggestResolution, refGroups, stripReference, adnName, invoiceIssues, lineState, lineUnit, orderLinesOf, supplierGroup, unitPrice, type InvoiceImport, type InvoiceLine, otherStoreLines, joinStores } from "./invoice-import";

const line = (o: Partial<InvoiceLine>): InvoiceLine => ({ id: "x", cantidad: 5, unidad: "docena", descripcion: "BODY DAMA", precio_unitario: 20, total_linea: 100, ...o });
const inv = (o: Partial<InvoiceImport>): InvoiceImport => ({ id: "i", archivo: "", branch: "la-fria", proveedor: "Maricell", numero: "1452", fecha: "", moneda: "USD", lineas: [], total_factura: 100, comentarios: "", photo_path: "", photo_type: "", ...o });

test("invoiceIssues: line maths and the total", () => {
  assert.deepEqual(invoiceIssues({ lineas: [line({})], total_factura: 100 }), []);
  assert.equal(invoiceIssues({ lineas: [line({ cantidad: 36, precio_unitario: 3.5, total_linea: 105 })], total_factura: 105 }).length, 1);
  assert.equal(invoiceIssues({ lineas: [line({})], total_factura: 110 }).length, 1);
  assert.equal(invoiceIssues({ lineas: [line({})], total_factura: null }).length, 1);
});

test("lineState: a doubt stays until she checks it; then a product or 'new' is needed", () => {
  assert.equal(lineState(line({ dudoso: true })), "doubt");
  assert.equal(lineState(line({ dudoso: true, revisada: true })), "unlinked");
  assert.equal(lineState(line({ link: { code: "1", name: "A" } })), "done");
  assert.equal(lineState(line({ nuevo: true })), "unlinked");
  assert.equal(lineState(line({ nuevo: true, departamento: "09" })), "unlinked");
  assert.equal(lineState(line({ nuevo: true, departamento: "09", nombre: "BODY DAMA P25" })), "unlinked");
  assert.equal(lineState(line({ nuevo: true, departamento: "09", nombre: "BODY DAMA P25", precio_venta: 25000 })), "done");
  assert.equal(lineState(line({ link: { code: "090178", name: "X" } })), "done");
});

test("supplierGroup ignores the store note in brackets and case", () => {
  assert.equal(supplierGroup("Corporación ELEONOR EMJ 27, C.A. (Sobre la Roca)"), supplierGroup("Corporación Eleonor EMJ 27, C.A. (Tribu Zabulon)"));
});

test("orderLinesOf puts the same thing of both stores on one line, in dozens = 12 pieces, cost from the rate", () => {
  let n = 0;
  const a = inv({ branch: "la-fria", lineas: [line({ cantidad: 5, link: { code: "10", name: "BODY DAMA P5" } })] });
  const b = inv({ id: "j", branch: "colon", numero: "1456", lineas: [line({ cantidad: 3 }), line({ descripcion: "OTRO", cantidad: 2 })] });
  const lines = orderLinesOf([a, b], 4000, () => `id${n++}`);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].qty, { "la-fria": 5, colon: 3 });
  assert.equal(lines[0].description, "BODY DAMA P5");
  assert.equal(lines[0].unit, "doc");
  assert.equal(lines[0].pieces_per_unit, 12);
  assert.equal(lines[0].cost, 80000);
  assert.deepEqual(lines[1].qty, { colon: 2 });
  assert.equal(orderLinesOf([a], null, () => "z")[0].cost, null);
});

test("without a unit price it is total / quantity, and the unit is und unless written", () => {
  assert.equal(unitPrice(line({ precio_unitario: null, cantidad: 36, total_linea: 150 })), 150 / 36);
  assert.equal(unitPrice(line({ precio_unitario: 20 })), 20);
  assert.equal(unitPrice(line({ precio_unitario: null, cantidad: null })), null);
  assert.equal(lineUnit(line({ unidad: null })), "und");
  assert.deepEqual(invoiceIssues({ lineas: [line({ precio_unitario: null, cantidad: 36, total_linea: 150, unidad: null })], total_factura: 150 }), []);
  const o = orderLinesOf([inv({ lineas: [line({ precio_unitario: null, cantidad: 36, total_linea: 150, unidad: null })] })], 4000, () => "a")[0];
  assert.equal(o.unit, "und");
  assert.equal(o.cost, Math.round((150 / 36) * 4000));
});

test("a new product goes to the order under its department, with no code", () => {
  const o = orderLinesOf([inv({ lineas: [line({ nuevo: true, departamento: "09", nombre: "BODY DAMA P25", precio_venta: 25000 })] })], null, () => "n")[0];
  assert.equal(o.group, "Ropa");
  assert.equal(o.description, "BODY DAMA P25");
  assert.deepEqual(o.links, {});
  assert.match(o.note, /PRODUCTO NUEVO · depto 09/);
});

test("adnName: uppercase, the P code follows the sale price, never past 80 characters", () => {
  assert.equal(adnName("body dama manga larga", 25000), "BODY DAMA MANGA LARGA P25");
  assert.equal(adnName("BODY DAMA P3", 25000), "BODY DAMA P25");
  assert.equal(adnName("body  dama", null), "BODY DAMA");
  assert.equal(adnName("body", 3300), "BODY P3.3");
  const long = adnName("X".repeat(100), 25000);
  assert.equal(long.length, 80);
  assert.ok(long.endsWith(" P25"));
});

test("refGroups: rows that only change the supplier reference and share the price group up", () => {
  const rows = [
    line({ id: "a", descripcion: "26003 Blusa DAMA S-XL", cantidad: 2, precio_unitario: 25, total_linea: 50 }),
    line({ id: "b", descripcion: "26012 Blusa DAMA S-XL", cantidad: 3, precio_unitario: 25, total_linea: 75 }),
    line({ id: "c", descripcion: "26013 Blusa DAMA S-XL", cantidad: 1, precio_unitario: 30, total_linea: 30 }),
    line({ id: "d", descripcion: "12 Colores", cantidad: 1, precio_unitario: 5, total_linea: 5 }),
  ];
  assert.equal(stripReference("26003 Blusa DAMA S-XL"), "Blusa DAMA S-XL");
  assert.equal(stripReference("12 Colores"), "12 Colores");
  assert.deepEqual(refGroups(rows).map((g) => g.map((x) => x.id)), [["a", "b"]]);
});

test("orderLinesOf: lines linked to the same product add up in the same store", () => {
  const lk = { code: "090178", name: "BLUSA DAMA" };
  const invo = inv({ lineas: [
    line({ id: "a", descripcion: "26003 Blusa", unidad: "doc", cantidad: 2, precio_unitario: 25, total_linea: 50, link: lk }),
    line({ id: "b", descripcion: "26012 Blusa", unidad: "doc", cantidad: 3, precio_unitario: 25, total_linea: 75, link: lk }),
  ] });
  const out = orderLinesOf([invo], 3600, () => "n");
  assert.equal(out.length, 1);
  assert.equal(out[0].qty["la-fria"], 5);
  assert.equal(out[0].cost, 90000);
  assert.ok(out[0].note.includes("26012"));
});

test("orderLinesOf: new products add up only with the same name, department, sale price and unit", () => {
  const n = (id: string, o: Partial<InvoiceLine>) => line({ id, descripcion: id, unidad: "doc", cantidad: 2, precio_unitario: 10, total_linea: 20, nuevo: true, nombre: "TOP DAMA P25", departamento: "09", precio_venta: 25000, ...o });
  const out = orderLinesOf([inv({ lineas: [n("a", {}), n("b", {}), n("c", { departamento: "08" }), n("d", { precio_venta: 20000 })] })], 3600, () => "n");
  assert.deepEqual(out.map((l) => l.qty["la-fria"]), [4, 2, 2]);
});

test("refGroups: a row joined by hand follows its id, a separated one leaves the automatic group", () => {
  const rows = [
    line({ id: "a", descripcion: "26003 Blusa DAMA", precio_unitario: 25 }),
    line({ id: "b", descripcion: "26012 Blusa DAMA", precio_unitario: 25 }),
    line({ id: "c", descripcion: "Blusa otra", precio_unitario: 30, grupo: "g1" }),
    line({ id: "d", descripcion: "Otra blusa", precio_unitario: 31, grupo: "g1" }),
  ];
  assert.deepEqual(refGroups(rows).map((g) => g.map((x) => x.id)), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(refGroups([{ ...rows[0], grupo: "-" }, ...rows.slice(1)]).map((g) => g.map((x) => x.id)), [["c", "d"]]);
});

test("suggestResolution: same reference (or text and price) in the other store's invoice gives its answer", () => {
  const other = inv({ branch: "colon", lineas: [
    line({ id: "o1", descripcion: "24002 Blusa DAMA", precio_unitario: 45, nuevo: true, nombre: "BLUSA P25", departamento: "09", precio_venta: 25000 }),
    line({ id: "o2", descripcion: "7720A Brassier", precio_unitario: 26, link: { code: "090020", name: "BRASIER A" } }),
    line({ id: "o3", descripcion: "Blusa sencilla", precio_unitario: 10, nuevo: true, nombre: "BLUSA S P10", departamento: "09", precio_venta: 10000 }),
  ] });
  const twin = (_f: string, code: string) => (code === "090020" ? { code: "090178", name: "BRASIER A LF" } : null);
  const l = (o: Partial<InvoiceLine>) => line({ id: "x", unidad: "docena", ...o });
  assert.deepEqual(suggestResolution(l({ descripcion: "24002 Blusa DAMA", precio_unitario: 45 }), "la-fria", [other], twin as never), { nuevo: true, nombre: "BLUSA P25", departamento: "09", precio_venta: 25000 });
  assert.deepEqual(suggestResolution(l({ descripcion: "7720A Brassier", precio_unitario: 26 }), "la-fria", [other], twin as never), { link: { code: "090178", name: "BRASIER A LF" }, nuevo: false, precio_venta: null });
  assert.equal(suggestResolution(l({ descripcion: "Blusa sencilla", precio_unitario: 10 }), "la-fria", [other], twin as never)?.nombre, "BLUSA S P10");
  assert.equal(suggestResolution(l({ descripcion: "Blusa sencilla", precio_unitario: 11 }), "la-fria", [other], twin as never), null);
  assert.equal(suggestResolution(l({ descripcion: "7720A Brassier" , precio_unitario: 26 }), "la-fria", [other], (() => null) as never), null);
});

test("a peso invoice costs what it says (no rate); a dollar invoice uses its own rate, else the fallback", () => {
  assert.equal(currencyOf(inv({ moneda: "COP" })), "COP");
  assert.equal(currencyOf(inv({ moneda: "Pesos" })), "COP");
  assert.equal(currencyOf(inv({ moneda: "" })), "USD");
  assert.equal(pesosPer(inv({ moneda: "COP", tasa: 4000 })), 1);
  assert.equal(pesosPer(inv({ tasa: 4100 }), 3600), 4100);
  assert.equal(pesosPer(inv({}), 3600), 3600);
  assert.equal(pesosPer(inv({ tasa: null }), 3600), null);
  // Lucas: all in pesos, in the same order as a dollar invoice of another store.
  const lucas = inv({ moneda: "COP", branch: "la-fria", lineas: [line({ descripcion: "LAPIZ", cantidad: 10, unidad: "und", precio_unitario: 1500, total_linea: 15000 })] });
  const usd = inv({ id: "j", branch: "colon", tasa: 4000, lineas: [line({ descripcion: "BORRADOR", cantidad: 2, unidad: "und", precio_unitario: 2, total_linea: 4 })] });
  const lines = orderLinesOf([lucas, usd], 3600, () => "n" + Math.random());
  assert.equal(lines.find((l) => l.description === "LAPIZ")!.cost, 1500);
  assert.equal(lines.find((l) => l.description === "BORRADOR")!.cost, 8000);
  assert.match(lines.find((l) => l.description === "LAPIZ")!.note, /COP 1500\/und/);
});

test("a linked line can carry a new ADN name: the order shows it, the link keeps ADN's", () => {
  const l = line({ link: { code: "030032", name: "PIZARRA LCD P10" }, nombre_nuevo: 'PIZARRA LCD 6.5" P7' });
  const [o] = orderLinesOf([inv({ lineas: [l] })], 3600, () => "n");
  assert.equal(o.description, 'PIZARRA LCD 6.5" P7');
  assert.equal(o.links["la-fria"]!.name, "PIZARRA LCD P10");
});

test("otherStoreLines: same supplier, other store, resolved rows that read alike", () => {
  const line = (id: string, descripcion: string, extra = {}) => ({ id, cantidad: 1, unidad: null, descripcion, precio_unitario: 7000, total_linea: 7000, ...extra });
  const link = { code: "1", name: "A" };
  const inv = [
    { branch: "la-fria" as const, proveedor: "Lucas", lineas: [line("a", "Set de cocina kitchen", { link }), line("b", "Cubo rubik", { link }), line("c", "Set de cocina")] },
    { branch: "colon" as const, proveedor: "Lucas", lineas: [line("d", "Set cocina kitchen", { link })] },
  ];
  assert.deepEqual(otherStoreLines(line("e", "Sets cocina kitchen"), "colon", inv, "Lucas").map((x) => x.id), ["a"]);
  assert.deepEqual(otherStoreLines(line("e", "Set cocina kitchen"), "colon", inv, "Boom"), []);
});

test("joinStores merges linked lines with the same figures and keeps the rest apart", () => {
  const line = (id: string, branch: "colon" | "la-fria", code: string, cost: number) =>
    ({ id, description: code, group: "", links: { [branch]: { code, name: code } }, qty: { [branch]: 2 }, unit: "und", pieces_per_unit: null, cost, price: 10, note: id });
  const out = joinStores([line("a", "la-fria", "1", 5), line("b", "la-fria", "2", 5)], [line("c", "colon", "10", 5), line("d", "colon", "20", 6)], (c, l) => (c === "10" && l === "1") || (c === "20" && l === "2"));
  assert.equal(out.length, 3);
  assert.deepEqual(out[0].qty, { "la-fria": 2, colon: 2 });
  assert.equal(out[2].id, "d");
});
