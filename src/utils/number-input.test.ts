import assert from "node:assert/strict";
import { test } from "node:test";
import { caretAfter, formatNumber, liveFormat, parseNumber } from "./number-input";

test("formatNumber groups thousands with dots and uses a comma for decimals", () => {
  assert.equal(formatNumber(25000), "25.000");
  assert.equal(formatNumber(1234567.5), "1.234.567,5");
  assert.equal(formatNumber(4.1667), "4,1667");
  assert.equal(formatNumber(150), "150");
  assert.equal(formatNumber(null), "");
});

test("liveFormat regroups as you type, and a typed dot is the decimal mark", () => {
  assert.equal(liveFormat("25000").text, "25.000");
  assert.equal(liveFormat("25.0000").text, "250.000");
  assert.equal(liveFormat("4.", 1).text, "4,");
  assert.equal(liveFormat("4.17", 1).text, "4,17");
  assert.equal(liveFormat("4,17").text, "4,17");
  assert.equal(liveFormat("007").text, "7");
  assert.equal(liveFormat("1,23456").text, "1,2345");
  assert.equal(liveFormat("abc").text, "");
});

test("the caret stays after the same digits", () => {
  const f = liveFormat("9999", null); // "9.999"
  assert.equal(f.text, "9.999");
  assert.equal(caretAfter(f.text, f.sig(4)), 5);
  assert.equal(caretAfter("25.000", 2), 2);
  assert.equal(caretAfter("25.000", 3), 4);
});

test("parseNumber reads the box back", () => {
  assert.equal(parseNumber("25.000"), 25000);
  assert.equal(parseNumber("4,17"), 4.17);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber("1.234.567,5"), 1234567.5);
});
