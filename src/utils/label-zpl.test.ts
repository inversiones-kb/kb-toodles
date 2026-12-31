import { test } from "node:test";
import assert from "node:assert/strict";
import { labelsZpl } from "./label-zpl";

test("one printer label per row, and a name cannot give orders to the printer", () => {
  const zpl = labelsZpl([{ code: "090546", name: "FRANELA ^XZ~JA NIÑA", qty: 4 }]);
  assert.equal(zpl.match(/\^XA/g)!.length, 3); // the separator, then 3 + 1
  assert.equal(zpl.match(/\^XZ/g)!.length, 3);
  assert.equal(zpl.includes("~"), false);
  assert.equal(zpl.match(/\^BCN/g)!.length, 4);
});
