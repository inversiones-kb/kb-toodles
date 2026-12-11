import assert from "node:assert/strict";
import test from "node:test";
import { matchProducts, mergeByBranch, pairKey, sentencesSoFar, withoutOffer } from "./assistant";

const products = ["LAPIZ MONGOL HB", "LAPICERO POINTER AZUL", "FOAMI ESCARCHADO ROJO", "CAJA DE COLORES X12", "COLOR JUMBO"].map((name, i) => ({
  code: String(100000 + i),
  name,
}));
const names = (text: string) => matchProducts(products, text).map((p) => p.name);

test("plurals find the singular name, without mixing up lápiz and lapicero", () => {
  assert.deepEqual(names("lápices"), ["LAPIZ MONGOL HB"]);
  assert.deepEqual(names("foamis"), ["FOAMI ESCARCHADO ROJO"]);
  assert.deepEqual(names("colores"), ["CAJA DE COLORES X12", "COLOR JUMBO"]);
  assert.deepEqual(names("lapiceros pointer"), ["LAPICERO POINTER AZUL"]);
  assert.deepEqual(names("de la"), []);
});

const item = (branch: "la-fria" | "colon", code: string, name: string, price: number, stock = 1) => ({ branch, code, name, price, stock });

test("the same product written differently in each store shares a row", () => {
  const rows = mergeByBranch([
    item("la-fria", "010555", "IMP FOAMI CARTA FUSCIA P500", 500, 3),
    item("colon", "010330", "FOAMI CARTA FUCSIA P500", 500, 5),
    item("la-fria", "011771", "IMP FOAMI CARTA VERDE P500", 500),
    item("colon", "010318", "FOAMI CARTA VERDE CLARO P500", 500),
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.find((r) => r.name.includes("FUSCIA"))!.stock, { "la-fria": 3, colon: 5 });
});

test("price decides between candidates, and two equal candidates stay apart", () => {
  const rows = mergeByBranch([
    item("la-fria", "1", "LENTE LECT DAM 1.00 P9", 9000),
    item("la-fria", "2", "LENTE LECTURA DAM 1.00 P8", 8000),
    item("colon", "3", "LENTE LECTURA DAM 1.00 P9", 9000),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.find((r) => r.price.colon)!.price, { "la-fria": 9000, colon: 9000 });
  assert.equal(mergeByBranch([item("la-fria", "1", "BOLSO P5", 5000), item("la-fria", "2", "BOLSO P5", 5000), item("colon", "3", "BOLSO P5", 5000)]).length, 3);
});

test("a single one on each side pairs even if the price differs, so it can be seen", () => {
  const rows = mergeByBranch([item("la-fria", "1", "LIBRO CHIQUI LECTURA INICIAL P6.5", 6500), item("colon", "2", "LIBRO CHIQUI LECTURA INICIAL P6", 6000)]);
  assert.deepEqual(rows.map((r) => r.price), [{ "la-fria": 6500, colon: 6000 }]);
});

test("a closing offer is dropped, the data stays", () => {
  assert.equal(withoutOffer("Quedan 16.969 lápices. El grupo es grande, así que si buscas uno, dime cuál."), "Quedan 16.969 lápices.");
  assert.equal(withoutOffer("Cuesta $4.500 el P4.5.\n\n¿Quieres que revise Colón?"), "Cuesta $4.500 el P4.5.");
  assert.equal(withoutOffer("¿Quieres decir foami escarchado?"), "¿Quieres decir foami escarchado?");
});

test("while writing, only whole sentences show and decimals don't cut them", () => {
  assert.equal(sentencesSoFar("Cuesta $4.500 el P4.5 y"), "");
  assert.equal(sentencesSoFar("Quedan 1.240 foamis. Hay ago"), "Quedan 1.240 foamis.");
  assert.equal(sentencesSoFar("Quedan 40. ¿Quieres ver Colón? "), "Quedan 40.");
});


test('"talla s" finds the T-S size and not the others', () => {
  const found = matchProducts([{ code: "1", name: "BOXER CK ALGODON T-S P5" }, { code: "2", name: "BOXER CK ALGODON T-M P5" }, { code: "3", name: "DOC BOXER CK ALGODON CAB P50" }], "boxer ck algodon talla s");
  assert.deepEqual(found.map((p) => p.code), ["1"]);
});

test("codes with a dash keep their order", () => {
  assert.equal(mergeByBranch([item("la-fria", "1", "TINTE 7-3 P8", 8000), item("colon", "2", "TINTE 3-7 P8", 8000)]).length, 2);
});

test('"de 1000" is the price when no name has that number, and "escarchado" finds "ESCAR"', () => {
  const list = [
    { code: "1", name: "FOAMI ESCAR CARTA ROJO P1", price: 1000 },
    { code: "2", name: "FOAMI ESCAR 4 CARTA ROJO P3.5", price: 3500 },
  ];
  assert.deepEqual(matchProducts(list, "foami escar carta de 1000").map((p) => p.code), ["1"]);
  assert.deepEqual(matchProducts(list, "foami escarchado carta a $1.000").map((p) => p.code), ["1"]);
  assert.deepEqual(matchProducts(list, "foami carta de mil").map((p) => p.code), ["1"]);
  assert.equal(matchProducts(list, "1000").length, 0);
  assert.equal(withoutOffer("No hay. Si lo nombras de otra forma, lo busco de nuevo."), "No hay.");
});

test("a bare number is a measure in the name, not a digit of the code", () => {
  const list = [
    { code: "010001", name: "FOAMI ESCAR 4 CARTA ROJO P3.5" },
    { code: "010944", name: "FOAMI ESCAR CARTA ROJO P1" },
    { code: "010945", name: "FOAMI ESCAR ROJO 70X90 P4" },
    { code: "010002", name: "PAQ FOAMI X10 125ML" },
  ];
  const codes = (text: string) => matchProducts(list, text).map((p) => p.code);
  assert.deepEqual(codes("foami escar 4 carta"), ["010001"]);
  assert.deepEqual(codes("foami 90"), ["010945"]);
  assert.deepEqual(codes("foami 10 125"), ["010002"]);
  assert.deepEqual(codes("010944"), ["010944"]);
});

test("pairKey: '50 MT' and '50MT' are the same measure", () => {
  assert.equal(pairKey("CINTA 50 MT P3"), pairKey("CINTA 50MT P3.5"));
});
