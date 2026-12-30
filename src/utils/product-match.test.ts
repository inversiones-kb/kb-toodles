import assert from "node:assert/strict";
import { test } from "node:test";
import { familyOptions, learnedName, matchWords, ranker } from "./product-match";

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

test("familyOptions completes a brand's family and drops what is for someone else", () => {
  const p = (code: string, name: string) => ({ code, name });
  const catalog = [
    p("1", "LICRA ZAY COLOR NIÑA 14-16 P12"), p("2", "LICRA ZAY COLOR NIÑA 4-12 P10"), p("3", "LICRA ZAY ESTAMP NIÑA T-14-20 P12"),
    p("4", "BLUSA ZAY NIÑA P12"), p("5", "LEGGINS JEAN SOTO DAM P13.3"), p("6", "CACHETERO ZAY ESTAMP DAM P4"),
  ];
  const got = familyOptions("LEGGINS NIÑA ZAY 14-16", [catalog[4], catalog[1]], catalog);
  // The row's size first; the woman's leggins, the blouse and the woman's panty are out.
  assert.deepEqual(got.options.map((o) => o.code), ["1", "3", "2"]);
  assert.equal(got.search, "licra zay");
  assert.deepEqual(familyOptions("MEDIAS", [catalog[3]], catalog), { options: [catalog[3]], search: null });
});
