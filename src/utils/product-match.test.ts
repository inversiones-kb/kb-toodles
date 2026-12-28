import assert from "node:assert/strict";
import { test } from "node:test";
import { learnedName, matchWords, ranker } from "./product-match";

const colas = [
  { name: "COLA CABELLO SATIN P1", price: 1000 },
  { name: "COLA CABELLO SATIN P2.5", price: 2500 },
  { name: "BALACA LISA P2.5", price: 2500, aliases: ["diadema"] },
];

test("among products with the same words, the one priced as its cost expects goes first", () => {
  assert.equal(ranker(colas)(matchWords("cola cabello"), 1500, 3)[0].price, 2500);
});

test("another name finds the product", () => {
  assert.equal(ranker(colas)(matchWords("diadema"), null, 3)[0].name, "BALACA LISA P2.5");
});

test("only words the product's name does not have are learned", () => {
  assert.equal(learnedName("Doc Moñas x12", "COLA CABELLO SATIN P3"), "moñas");
  assert.equal(learnedName("Colas cabello", "COLA CABELLO SATIN P3"), null);
  assert.equal(learnedName("24002 S-XL", "BLUSA P25"), null);
});

test("the catalog's abbreviations are found by the whole word", () => {
  assert.equal(ranker([{ name: "COLA CAB X2 P2.5", price: 2500 }])(matchWords("cabello"), null, 3).length, 1);
});
