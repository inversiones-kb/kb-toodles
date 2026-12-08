import assert from "node:assert/strict";
import test from "node:test";
import { rankMismatches } from "./mismatches";
import type { DayShiftSummary } from "./today";

const shift = (short: string, diff: number, status = "CHECKED") =>
  ({ short, cashier: short, status, diff, balanced: Math.abs(diff) < 1000, bank: [] }) as unknown as DayShiftSummary;

test("ranks by money short, skips squared cashiers and unchecked shifts", () => {
  const people = rankMismatches([shift("Ana", -5000), shift("Ana", 2000), shift("Bea", -90000), shift("Cira", 0), shift("Ana", -1, "OPEN")]);
  assert.deepEqual(
    people.map((p) => [p.name, p.shifts, p.off, p.short, p.over]),
    [["Bea", 1, 1, -90000, 0], ["Ana", 2, 2, -5000, 2000]],
  );
});
