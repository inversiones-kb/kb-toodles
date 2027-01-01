import { test } from "node:test";
import assert from "node:assert/strict";
import { fit, labelsZpl } from "./label-zpl";

test("one printer label per row, and a name cannot give orders to the printer", () => {
  const zpl = labelsZpl([{ code: "090546", name: "FRANELA ^XZ~JA NIÑA", qty: 4 }]);
  assert.equal(zpl.match(/\^XA/g)!.length, 3); // the heading, then 3 + 1
  assert.equal(zpl.match(/\^XZ/g)!.length, 3);
  assert.equal(zpl.includes("~"), false);
  assert.equal(zpl.match(/\^BCN/g)!.length, 4);
});

test("a long name is cut into lines that fit, so nothing is printed on top of another line", () => {
  const { size, lines } = fit("LICRA ALGODON NEGRA ZAY NIÑAT-4-12 P12", 156, [[24, 3], [20, 4]]);
  assert.equal(size, 20);
  assert.deepEqual(lines, ["LICRA ALGODON", "NEGRA ZAY", "NIÑAT-4-12 P12"]);
  const cut = fit("PANTY ".repeat(20) + "P9", 156, [[24, 3], [18, 4]]).lines;
  assert.equal(cut.length, 4);
  assert.equal(cut[2].endsWith("..."), true); // dots where something was left out
});

test("several products: a first row for the order and a cut line before each; one product has neither", () => {
  const order = { supplier: "ANDRES", date: "01/01/2027" };
  const one = { code: "090546", name: "FRANELA", qty: 3 };
  const single = labelsZpl([one], "colon", order);
  assert.equal(single.match(/\^XA/g)!.length, 2);
  assert.equal(single.includes("^GFA,200,"), false); // no scissors
  const all = labelsZpl([one, { ...one, code: "090547" }], "colon", order);
  assert.equal(all.match(/\^XA/g)!.length, 5); // order row, then heading + labels twice
  assert.equal(all.match(/\^GFA,200,/g)!.length, 6); // three pairs of scissors on each cut
  assert.equal(all.includes("^FD6^FS"), true); // the order row counts the labels of both
});
