import assert from "node:assert/strict";
import test from "node:test";
import type { OrderLine } from "../validations/purchase-order.validations";
import { settleMix, splitAgain, splitLine } from "./split-line";
import { fixQty, splitCounted } from "./split-line";

const row: OrderLine = { id: "r", description: "camisilla", group: "", links: {}, qty: { "la-fria": 71 }, unit: "und", note: "", cost: 5500 };
let n = 0;
const id = () => `n${++n}`;
const picks = (...qty: (number | null)[]) => qty.map((q, i) => ({ code: `00000${i}`, name: `T${i}`, qty: q }));
const qtys = (lines: OrderLine[]) => lines.map((l) => l.qty["la-fria"]);

test("surtido shares the total evenly; given quantities are kept", () => {
  assert.deepEqual(qtys(splitLine(row, "la-fria", picks(null, null, null, null), id)), [18, 18, 18, 17]);
  assert.deepEqual(qtys(splitLine(row, "la-fria", picks(40, 31), id)), [40, 31]);
  const [a] = splitLine({ ...row, qty: { "la-fria": 2 }, unit: "doc", cost: 24000 }, "la-fria", picks(null, null), id);
  assert.deepEqual([a.qty["la-fria"], a.unit, a.cost], [12, "und", 2000]);
});

test("the count settles surtido lines: only the total's difference stays", () => {
  const lines = splitLine(row, "la-fria", picks(null, null, null), id);
  const counted = (...c: number[]) => lines.map((l, i) => ({ ...l, counted: { "la-fria": c[i] } }));
  assert.deepEqual(qtys(settleMix(counted(41, 30, 0), "la-fria")), [41, 30]);
  // One short: the biggest one carries it.
  assert.deepEqual(qtys(settleMix(counted(40, 30, 0), "la-fria")), [41, 30]);
  assert.equal(settleMix(lines, "la-fria"), lines);
});

test("sharing again keeps what she set on a code that stays; one code is an ordinary line", () => {
  const [a, b] = splitLine(row, "la-fria", picks(40, 31), id);
  const again = splitAgain([a, { ...b, cost: 7000 }], "la-fria", picks(30, 30, 11), id);
  assert.deepEqual(qtys(again), [30, 30, 11]);
  assert.deepEqual(again.map((l) => l.cost), [5500, 7000, 5500]);
  const [one] = splitAgain([a, b], "la-fria", picks(null), id);
  assert.deepEqual([one.qty["la-fria"], one.split], [71, undefined]);
});

test("in the review the codes arrive already counted and no counted code is dropped", () => {
  const row = { id: "r", description: "MEDIA", group: "", links: {}, qty: { "la-fria": 2 }, unit: "und", note: "", photo: { "la-fria": "p.jpg" } };
  let n = 0;
  const made = splitLine(row, "la-fria", [{ code: "1", name: "A", qty: null }, { code: "2", name: "B", qty: null }], () => `n${n++}`);
  // Six came where the invoice says two: both codes stay, the difference shows.
  const done = settleMix(splitCounted(made, "la-fria", { "1": 3, "2": 3 }, row), "la-fria");
  assert.deepEqual(done.map((l) => [l.counted!["la-fria"], l.qty["la-fria"], l.photo!["la-fria"]]), [[3, 1, "p.jpg"], [3, 1, "p.jpg"]]);
});

test("a misread quantity is corrected on a split row", () => {
  const mix = fixQty(splitLine(row, "la-fria", picks(null, null), id), "la-fria", 61);
  assert.deepEqual(qtys(mix), [31, 30]);
  assert.equal(mix[0].split!.total, 61);
  const told = splitLine(row, "la-fria", picks(40, 31), id);
  const fixed = fixQty(told, "la-fria", 30, told[1].id);
  assert.deepEqual(qtys(fixed), [40, 30]);
  assert.equal(fixed[0].split!.total, 70);
});
