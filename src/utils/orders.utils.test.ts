import assert from "node:assert/strict";
import test from "node:test";
import type { OrderLine } from "../validations/purchase-order.validations";
import {
  autoPair, buildDraftIndex, buildNameIndex, draftLabel, productKeys, clearProductQty, cleanName, costPerPiece, groupLines, normalizeName,
  orderToText, orderTotal, parseQty, setProductQty, setProductQtys,
  ago, applyMemoryDefaults, applyMemoryLinks, costSuggestion, supplierKey, autoRef } from "./orders.utils";

const id = () => "id";
const lf = { branch: "la-fria" as const, code: "010531", name: "FOAMI ESCAR CARTA AMARILLO P1", group: "Papelería" };

test("parses what she writes in the notebook", () => {
  assert.deepEqual(parseQty("10"), { qty: 10, unit: undefined });
  assert.deepEqual(parseQty("10 paq"), { qty: 10, unit: "paq" });
  assert.deepEqual(parseQty("6 Docenas"), { qty: 6, unit: "doc" });
  assert.deepEqual(parseQty("1,5 bulto"), { qty: 1.5, unit: "bulto" });
  assert.equal(parseQty("0"), null);
  assert.equal(parseQty("diez"), null);
  assert.equal(parseQty(""), null);
});

test("names compare without the price code, case or accents", () => {
  assert.equal(cleanName("FOAMI ESCAR CARTA AZUL REY P3.5"), "FOAMI ESCAR CARTA AZUL REY");
  assert.equal(normalizeName("Foami  Escar Cartá P1"), normalizeName("FOAMI ESCAR CARTA P2"));
  const index = buildNameIndex([{ name: "A P1" }, { name: "B P2" }, { name: "A P3" }]);
  assert.equal(index.get("A"), null);
  assert.equal(index.get("B")?.name, "B P2");
});

test("adding keeps one line per product and per-branch quantities", () => {
  let lines = setProductQty([], lf, 10, "paq", id);
  lines = setProductQty(lines, lf, 6, undefined, id);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].qty["la-fria"], lines[0].unit], [6, "paq"]);
  // Linking the Colón twin by hand, then ordering there, lands on the same line.
  lines = [{ ...lines[0], links: { ...lines[0].links, colon: { code: "020590", name: "x" } } }];
  lines = setProductQty(lines, { ...lf, branch: "colon", code: "020590" }, 3, "doc", () => "other");
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].qty["la-fria"], lines[0].qty.colon, lines[0].unit], [6, 3, "doc"]);
});

test("clearing a quantity drops empty lines but keeps ones with data", () => {
  const lines = setProductQty([], lf, 10, "paq", id);
  assert.equal(clearProductQty(lines, "la-fria", "010531").length, 0);
  const withCost: OrderLine[] = [{ ...lines[0], cost: 5000 }];
  assert.equal(clearProductQty(withCost, "la-fria", "010531").length, 1);
});

test("cost per piece and order total", () => {
  const [l] = setProductQty([], lf, 2, "doc", id);
  assert.equal(costPerPiece({ ...l, cost: 12000 }), 1000);
  assert.equal(costPerPiece({ ...l, unit: "paq", cost: 12000 }), null);
  assert.equal(costPerPiece({ ...l, unit: "paq", cost: 12000, pieces_per_unit: 6 }), 2000);
  assert.equal(orderTotal([{ ...l, cost: 12000, qty: { "la-fria": 2, colon: 1 } }, { ...l, cost: null }]), 36000);
});

test("supplier text has quantities per branch and no money", () => {
  let lines = setProductQty([], lf, 10, "paq", id);
  lines = setProductQty(lines, { ...lf, code: "010532", name: "FOAMI ESCAR CARTA AZUL CLARO P1" }, 6, "paq", () => "b");
  lines = setProductQty(lines, { ...lf, code: "010533", name: "STRUCK P1" }, 5, "paq", () => "c");
  lines = lines.map((l) => (l.id === "c" ? { ...l, qty: {} } : l)).map((l) => ({ ...l, cost: 9999, price: 8888 }));
  lines[1] = { ...lines[1], qty: { ...lines[1].qty, colon: 4 }, note: "oferta" };
  const text = orderToText({ ref: "1", supplier: "LUVE", created_at: "2026-12-06T10:00:00Z", lines });
  assert.equal(
    text,
    "PEDIDO #1 - LUVE - 06/12/2026\n\nPAPELERÍA\n- La Fría: 10 paq · FOAMI ESCAR CARTA AMARILLO\n- La Fría: 6 paq | Colón: 4 paq · FOAMI ESCAR CARTA AZUL CLARO (oferta)",
  );
  assert.ok(!text.includes("9999") && !text.includes("STRUCK"));
  assert.deepEqual(groupLines(lines).map((g) => g.group), ["Papelería"]);
});

test("pairing merges a product added from both branches into one line", () => {
  const co = { branch: "colon" as const, code: "020314", name: "FOAMI ESCAR CARTA AMARILLO P1", group: "Papelería" };
  let lines = setProductQty([], lf, 10, "paq", id);
  lines = setProductQty(lines, co, 3, "paq", () => "second");
  const index = {
    "la-fria": buildNameIndex([{ code: lf.code, name: lf.name }, { code: "010599", name: "OTRO P1" }]),
    colon: buildNameIndex([{ code: co.code, name: "Foami Escar Carta Amarillo P2" }]),
  };
  const paired = autoPair(lines, index)!;
  assert.equal(paired.length, 1);
  assert.deepEqual([paired[0].qty["la-fria"], paired[0].qty.colon], [10, 3]);
  assert.deepEqual([paired[0].links["la-fria"]?.code, paired[0].links.colon?.code], ["010531", "020314"]);
  assert.equal(autoPair(paired, index), null);
  // A line the user unlinked is left alone, and ambiguous names never pair.
  assert.equal(autoPair([{ ...lines[0], pair_off: true }], index), null);
  assert.equal(autoPair([lines[0]], { ...index, colon: buildNameIndex([{ code: "1", name: "X P1" }, { code: "2", name: "X P2" }]) }), null);
  // Two lines already sharing a linked product (e.g. linked by hand) also merge.
  const dup = [
    { ...lines[0], links: { "la-fria": lf && { code: lf.code, name: lf.name }, colon: { code: "020314", name: "x" } } },
    { ...lines[0], id: "dup", links: { colon: { code: "020314", name: "x" } }, qty: { colon: 3 } },
  ];
  assert.deepEqual(autoPair(dup, { "la-fria": new Map(), colon: new Map() })?.map((l) => l.qty), [{ "la-fria": 10, colon: 3 }]);
});

test("spots products that already sit in another draft", () => {
  const lines = setProductQty([], lf, 10, "paq", id);
  assert.deepEqual(productKeys(lines), ["la-fria:010531"]);
  assert.deepEqual(productKeys(lines.map((l) => ({ ...l, qty: {} }))), []);
  const drafts = [
    { id: "a", ref: "7", supplier: "", created_at: "2026-12-06T10:00:00Z", product_keys: ["la-fria:010531"] },
    { id: "b", ref: "", supplier: "LUVE", created_at: "2026-12-06T10:00:00Z", product_keys: ["la-fria:010531", "colon:020314"] },
    { id: "c", ref: "", supplier: "", created_at: "2026-12-06T10:00:00Z" },
  ];
  assert.deepEqual(buildDraftIndex(drafts, "b"), { "la-fria:010531": ["#7"] });
  assert.deepEqual(buildDraftIndex(drafts, undefined)["la-fria:010531"], ["#7", "LUVE"]);
  assert.match(draftLabel(drafts[2]), /^Borrador 0[56]\/12 \d\d:\d\d$/);
});

test("one tap orders the same product for both branches on a single line", () => {
  const co = { branch: "colon" as const, code: "010143", name: "FOAMI ESCAR CARTA AMARILLO P1", group: "Papelería" };
  let lines = setProductQtys([], [{ p: lf, qty: 3 }, { p: co, qty: 6 }], "paq", id);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].qty, { "la-fria": 3, colon: 6 });
  assert.equal(lines[0].links.colon?.code, "010143");
  // Editing from the other branch finds the same line and keeps the other quantity.
  lines = setProductQtys(lines, [{ p: co, qty: 4 }], undefined, id);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].qty, { "la-fria": 3, colon: 4 });
  // Clearing one branch keeps the line; clearing both drops it.
  lines = setProductQtys(lines, [{ p: lf, qty: null }], undefined, id);
  assert.deepEqual(lines[0].qty, { colon: 4 });
  assert.equal(setProductQtys(lines, [{ p: lf, qty: null }, { p: co, qty: null }], undefined, id).length, 0);
  // Nothing to order and nothing there: no empty line appears.
  assert.equal(setProductQtys([], [{ p: lf, qty: null }], undefined, id).length, 0);
});

const mem = (branch: "la-fria" | "colon", code: string, extra = {}) => ({ branch, code, ...extra });

test("remembered links fill the other branch, unless the line was unpaired on purpose", () => {
  const lines = setProductQty([], lf, 3, "paq", id);
  const memoryOf = (b: string, code: string) =>
    b === "la-fria" && code === lf.code ? mem("la-fria", code, { link: { code: "020001", name: "OTRO NOMBRE P2" } }) : undefined;
  const linked = applyMemoryLinks(lines, memoryOf)!;
  assert.deepEqual(linked[0].links.colon, { code: "020001", name: "OTRO NOMBRE P2" });
  assert.equal(applyMemoryLinks(linked, memoryOf), null);
  assert.equal(applyMemoryLinks([{ ...lines[0], pair_off: true }], memoryOf), null);
});

test("new lines start from what was remembered; existing ones are left alone", () => {
  const memoryOf = (_b: string, code: string) =>
    code === lf.code
      ? mem("la-fria", code, { unit: "bulto", pieces_per_unit: 100, description: "Foami carta rojo", group: "Foamis" })
      : undefined;
  const prev: OrderLine[] = [];
  const next = setProductQty(prev, lf, 3, undefined, id);
  const [l] = applyMemoryDefaults(prev, next, memoryOf, false);
  assert.deepEqual([l.unit, l.pieces_per_unit, l.description, l.group], ["bulto", 100, "Foami carta rojo", "Foamis"]);
  // A unit chosen on the spot wins over the remembered one.
  assert.equal(applyMemoryDefaults(prev, next, memoryOf, true)[0].unit, next[0].unit);
  // Lines that were already there are not touched.
  assert.equal(applyMemoryDefaults(next, next, memoryOf, false)[0], next[0]);
});

test("cost suggestion prefers the same supplier and says when it is someone else's", () => {
  const m = {
    branch: "la-fria" as const, code: "1",
    last: { qty: 3, cost: 9000, pieces_per_unit: 10, supplier: "OTRO", at: "2026-11-01T00:00:00Z" },
    by_supplier: { LUVE: { cost: 12000, pieces_per_unit: 12, supplier: "Luve", at: "2026-12-01T00:00:00Z" } },
  };
  assert.deepEqual(costSuggestion(m, " luve "), { cost: 12000, pieces: 12, supplier: "Luve", at: "2026-12-01T00:00:00Z", sameSupplier: true });
  const other = costSuggestion(m, "Nuevo")!;
  assert.deepEqual([other.cost, other.supplier, other.sameSupplier], [9000, "OTRO", false]);
  assert.equal(costSuggestion(undefined, "x"), null);
  assert.equal(supplierKey("La Proveeduría, C.A."), "LA_PROVEEDURIA_C_A");
});

test("relative dates read like a person would say them", () => {
  const now = new Date("2026-12-20T12:00:00Z").getTime();
  assert.equal(ago("2026-12-20T08:00:00Z", now), "hoy");
  assert.equal(ago("2026-12-19T08:00:00Z", now), "hace 1 día");
  assert.equal(ago("2026-12-08T08:00:00Z", now), "hace 12 días");
  assert.equal(ago("2026-11-26T08:00:00Z", now), "hace 3 sem");
  assert.equal(ago("2026-08-20T08:00:00Z", now), "hace 4 meses");
});

test("orderedUnits: pieces ordered when the unit says how many a piece holds", async () => {
  const { orderedUnits } = await import("./orders.utils");
  const line = (unit: string, qty: number, pieces?: number) =>
    ({ id: "1", description: "X", group: "g", links: {}, qty: { "la-fria": qty }, unit, pieces_per_unit: pieces, note: "" }) as never;
  assert.equal(orderedUnits(line("doc", 3), "la-fria"), 36); // a doc is 12
  assert.equal(orderedUnits(line("paq", 5, 24), "la-fria"), 120);
  assert.equal(orderedUnits(line("und", 7), "la-fria"), 7);
  assert.equal(orderedUnits(line("bulto", 2), "la-fria"), null); // no way to count pieces
  assert.equal(orderedUnits(line("doc", 3), "colon"), null); // nothing ordered for that branch
});

test("checking a line: arrived quantity, differences and the list to load", async () => {
  const { arrivedQty, diffCount, expectedUnits, loadListText } = await import("./orders.utils");
  const l = (qty: number, received?: number, over: object = {}) =>
    ({ id: "1", description: "LENTE LECT PASTA P3", group: "g", links: { "la-fria": { code: "012345", name: "LENTE" } }, qty: { "la-fria": qty }, unit: "doc", cost: 24, note: "", received: received === undefined ? undefined : { "la-fria": received }, ...over }) as never;
  assert.equal(arrivedQty(l(20), "la-fria"), 20); // not checked: as ordered
  assert.equal(arrivedQty(l(20, 18), "la-fria"), 18);
  assert.equal(diffCount([l(20), l(20, 20), l(20, 18), l(20, 0)]), 2);
  assert.equal(expectedUnits(l(20, 18), "la-fria", false), 240); // sent: what was ordered (20 doc)
  assert.equal(expectedUnits(l(20, 18), "la-fria", true), 216); // arrived: what came (18 doc)
  assert.equal(expectedUnits(l(20, 0), "la-fria", true), 0); // did not come: nothing to wait for
  const text = loadListText([l(20, 18), l(5, 0)]);
  assert.match(text, /La Fría/);
  assert.match(text, /012345\tLENTE LECT PASTA\t18\tdoc\t216\t2/); // cost 24 per doc = 2 per piece
  assert.equal(text.split("\n").filter((x) => x.startsWith("012345")).length, 1); // the 0-arrived line is left out
  const priced = loadListText([l(20, 18, { price: 3500, links: { "la-fria": { code: "012345", name: "LENTE LECT PASTA P3" } } })]);
  assert.match(priced, /\t3500\tLENTE LECT PASTA P3\.5/); // sale price and the name with its new P
});

test("what is ready to load into ADN: a code and the pieces that arrived", async () => {
  const { loadReadiness } = await import("./orders.utils");
  const l = (over: object) => ({ id: "1", description: "LENTE P3", group: "g", links: { "la-fria": { code: "012345", name: "LENTE" } }, qty: { "la-fria": 20 }, unit: "doc", note: "", ...over }) as never;
  const { ready, problems } = loadReadiness([l({ received: { "la-fria": 18 } }), l({ links: {} }), l({ unit: "bulto" }), l({ received: { "la-fria": 0 } })]);
  assert.deepEqual(ready.map((r) => [r.code, r.pieces]), [["012345", 216]]); // 18 doc arrived
  assert.deepEqual(problems.map((p) => p.reason), ["no tiene código de esta tienda", "falta cuántas piezas trae cada bulto"]); // nothing arrived: not listed
});

test("units are forgiving: uni, Unidad. and u all mean und", async () => {
  const { canonicalUnit, orderedUnits, piecesUnknown } = await import("./orders.utils");
  for (const t of ["uni", "Unidad.", "u", "UND", "unid", "pza", "Piezas", " unidades "]) assert.equal(canonicalUnit(t), "und", t);
  for (const t of ["doc", "docena", "Docenas", "doce"]) assert.equal(canonicalUnit(t), "doc", t);
  assert.equal(canonicalUnit("pa"), "pa"); // paq or par: stays as typed
  assert.equal(canonicalUnit("bulto"), "bulto");
  const line = (unit: string) => ({ id: "1", description: "X", group: "g", links: {}, qty: { "la-fria": 5 }, unit, note: "" }) as never;
  assert.equal(orderedUnits(line("uni"), "la-fria"), 5);
  assert.equal(orderedUnits(line("docena"), "la-fria"), 60);
  assert.equal(piecesUnknown(line("bulto")), true);
  assert.equal(piecesUnknown(line("uni")), false);
});

test("joining one product's two lines keeps what each store did", () => {
  const link = (code: string) => ({ code, name: "PELOTA" });
  const base = { description: "PELOTA", group: "", unit: "und", note: "" };
  const lines = [
    { ...base, id: "a", links: { "la-fria": link("1"), colon: link("2") }, qty: { "la-fria": 4 }, counted: { "la-fria": 6 } },
    { ...base, id: "b", links: { colon: link("2") }, qty: { colon: 3 }, ordered: { colon: 0 }, recount: { colon: true } },
  ];
  const [line] = autoPair(lines, { "la-fria": new Map(), colon: new Map() })!;
  assert.deepEqual(line.qty, { "la-fria": 4, colon: 3 });
  assert.deepEqual(line.recount, { colon: true });
  assert.deepEqual(line.ordered, { colon: 0 });
  assert.deepEqual(line.counted, { "la-fria": 6 });
});

test("two lines of one store given the same product add up", () => {
  const base = { description: "CUBO", group: "", unit: "und", note: "", links: { "la-fria": { code: "1", name: "CUBO" } } };
  const [line] = autoPair([{ ...base, id: "a", qty: { "la-fria": 4 } }, { ...base, id: "b", qty: { "la-fria": 3 } }], { "la-fria": new Map(), colon: new Map() })!;
  assert.deepEqual(line.qty, { "la-fria": 7 });
});

test("autoRef names an order after what it has most of", () => {
  const line = (name: string, description = "") => ({ description, links: name ? { "la-fria": { name } } : {} });
  assert.equal(autoRef([line("YJ RELOJ DESPERTADOR P25"), line("RELOJ METAL P20"), line("TINTE KERATON P9"), line("", "moñas")]), "Reloj, tinte y moñas");
  assert.equal(autoRef([line("TINTE KERATON P9")]), "Tinte");
  assert.equal(autoRef([]), "");
});
