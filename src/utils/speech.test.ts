import assert from "node:assert/strict";
import test from "node:test";
import { speakable } from "./speech";

test("money is read as words, with its sign", () => {
  assert.equal(speakable("Faltan -$158.000 en la caja 2."), "Faltan menos 158.000 pesos en la caja 2.");
  assert.equal(speakable("Punto -Bs 1.530,01 y pago móvil +Bs 1.530,01."), "Punto menos 1.530,01 bolívares y pago móvil más 1.530,01 bolívares.");
  assert.equal(speakable("Cuesta $1.500.\n\nHay **dos**."), "Cuesta 1.500 pesos. Hay dos.");
});
