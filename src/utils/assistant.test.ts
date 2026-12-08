import assert from "node:assert/strict";
import test from "node:test";
import { matchProducts, mergeByBranch, sentencesSoFar, withoutOffer } from "./assistant";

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

test("branches share a row only when code and name agree", () => {
  const rows = mergeByBranch([
    { branch: "la-fria", code: "010001", name: "LAPIZ", stock: 3, price: 1000 },
    { branch: "colon", code: "010001", name: "Lápiz", stock: 5, price: 1100 },
    { branch: "colon", code: "010002", name: "OTRO", stock: 1, price: 500 },
    { branch: "la-fria", code: "010002", name: "DISTINTO", stock: 2, price: 700 },
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].stock, { "la-fria": 3, colon: 5 });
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

