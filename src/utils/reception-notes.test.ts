import { test } from "node:test";
import assert from "node:assert/strict";
import { NoteRow, orderNotes } from "./reception-notes";

const row = (number: string, code: string, qty: number): NoteRow => ({ number, date: number.slice(0, 10), note: "", usd: 1, code, qty });
const rows = [row("2026/12/22-03", "A", 18), row("2026/12/22-03", "B", 24), row("2026/12/30-04", "A", 24), row("2026/12/30-04", "B", 10)];
const wanted = [{ code: "A", qty: 24 }, { code: "B", qty: 10 }];
const numbers = (r: NoteRow[]) => orderNotes(r, wanted).map((n) => n.number);

test("another purchase of the same products is left out by its quantities", () => {
  assert.deepEqual(numbers(rows), ["2026/12/30-04"]);
  assert.equal(numbers(rows.slice(0, 2)).length, 1);
  assert.deepEqual(numbers([...rows.slice(0, 2), row("p1", "A", 24), row("p2", "B", 10)]).sort(), ["p1", "p2"]);
});
