import assert from "node:assert/strict";
import test from "node:test";
import { groupRows, transferable } from "./two-stores";

const side = (stock: number, need: number, pace = 0, score = need) => ({ product: { stock }, need, pace, season: 1, score });

test("transferable keeps what the giving store sells in those weeks", () => {
  assert.equal(transferable(30, side(100, 0, 10), 4), 30);
  assert.equal(transferable(80, side(100, 0, 10), 4), 60);
  assert.equal(transferable(30, side(41, 0, 10), 4), 0); // only 1 to spare
  assert.equal(transferable(30, side(20, 0), 4, 15), 5); // its own minimum stays
});

test("a row counts once with both stores' urgency", () => {
  const { groups } = groupRows([
    { id: "a", group: "X", sides: { "la-fria": side(0, 5), colon: side(0, 5) } },
    { id: "b", group: "X", sides: { colon: side(3, 7) } },
  ]);
  assert.deepEqual(groups[0].items.map((r) => r.id), ["a", "b"]);
  assert.equal(groups[0].out, 1);
});
