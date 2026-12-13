import assert from "node:assert/strict";
import { test } from "node:test";
import { nextCode, pickDepartment } from "./new-products";

test("nextCode: one above the highest, counting reserved and ignoring other departments", () => {
  assert.equal(nextCode("16", ["160001", "160027", "170500"], []), "160028");
  assert.equal(nextCode("16", ["160027"], ["160028", "160029"]), "160030");
  assert.equal(nextCode("05", [], []), "050001");
  assert.equal(nextCode("16", ["169999"], []), null);
});

test("pickDepartment: by digits, by name, or the options", () => {
  const d = [{ prefix: "16", name: "Lentes" }, { prefix: "06", name: "Papelería" }, { prefix: "07", name: "Papelería escolar" }];
  assert.deepEqual(pickDepartment("16", d), d[0]);
  assert.deepEqual(pickDepartment("lentes", d), d[0]);
  assert.ok("options" in pickDepartment("papeleria", d));
  assert.ok("options" in pickDepartment(undefined, d));
});
