import assert from "node:assert/strict";
import test from "node:test";
import { fixName, priceCode } from "./product-names";

test("tier A only touches whitespace", () => {
  assert.equal(fixName(" LIGA  PLATA 25G REF-LA25G P2 ", ["A"]), "LIGA PLATA 25G REF-LA25G P2");
  assert.equal(fixName("TIRRO 18 MM X 20 M P3.5", ["A"]), "TIRRO 18 MM X 20 M P3.5");
});
test("tier B splits a glued price code, never a normal one", () => {
  assert.equal(fixName("PLUMON OFFI-ESCO DOBLE PUNTAP2", ["B"]), "PLUMON OFFI-ESCO DOBLE PUNTA P2");
  assert.equal(fixName("GOMA BARRA ETERNA COLOR 36GRP4.5", ["B"]), "GOMA BARRA ETERNA COLOR 36GR P4.5");
  assert.equal(fixName("FOAMI AZUL REY 70X90 P4", ["B"]), "FOAMI AZUL REY 70X90 P4");
  assert.equal(fixName("LAPIZ P500", ["B"]), "LAPIZ P500");
});
test("tier C writes every reference as REF-", () => {
  assert.equal(fixName("POINTER MARC RF-PM803 P2.5", ["C"]), "POINTER MARC REF-PM803 P2.5");
  assert.equal(fixName("TIJERA ZP #8 REF - ZP630 P9", ["C"]), "TIJERA ZP #8 REF-ZP630 P9");
  assert.equal(fixName("GRAPA OFFI-ESCO X5000 RF OE-300 P5", ["C"]), "GRAPA OFFI-ESCO X5000 REF-OE-300 P5");
  assert.equal(fixName("IMPERMEABLE REF C011 P5.5", ["C"]), "IMPERMEABLE REF-C011 P5.5");
  assert.equal(fixName("X REF-A1 P1", ["C"]), "X REF-A1 P1");
  assert.equal(fixName("PREREF-X P1", ["C"]), "PREREF-X P1");
  assert.equal(fixName("CALCULADORA 12D KADIO RF KD-3870B", ["C"]), "CALCULADORA 12D KADIO REF-KD-3870B");
});
test("tier D rewrites only the final price code to match the real price", () => {
  assert.equal(priceCode(3000), "P3");
  assert.equal(priceCode(3300), "P3.3");
  assert.equal(priceCode(16600), "P16.6");
  assert.equal(priceCode(700), "P700");
  assert.equal(fixName("CINTA INVISIBLE CLICKIT P1", ["D"], 3000), "CINTA INVISIBLE CLICKIT P3");
  assert.equal(fixName("PIERCING TUNEL P1", ["D"], 900), "PIERCING TUNEL P900");
  assert.equal(fixName("CALCULADORA 12DG P15 REF-X1 P15", ["D"], 16600), "CALCULADORA 12DG P15 REF-X1 P16.6");
  // No P code, or no price: untouched.
  assert.equal(fixName("PONER EN 0", ["D"], 3000), "PONER EN 0");
  assert.equal(fixName("X P1", ["D"]), "X P1");
  assert.equal(fixName("X P1", ["D"], 0), "X P1");
});
