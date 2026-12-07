import assert from "node:assert/strict";
import test from "node:test";
import { bolivaresInWords } from "./amount";

test("amounts in words, so a thousandfold typo reads very differently", () => {
  assert.equal(bolivaresInWords(8500), "ocho mil quinientos bolívares");
  assert.equal(bolivaresInWords(8500000), "ocho millones quinientos mil bolívares");
  assert.equal(bolivaresInWords(5270.5), "cinco mil doscientos setenta bolívares con 50 céntimos");
  assert.equal(bolivaresInWords(1), "un bolívar");
  assert.equal(bolivaresInWords(100), "cien bolívares");
  assert.equal(bolivaresInWords(1000000), "un millón de bolívares");
  assert.equal(bolivaresInWords(21131), "veintiún mil ciento treinta y un bolívares");
  assert.equal(bolivaresInWords(0), "");
});
