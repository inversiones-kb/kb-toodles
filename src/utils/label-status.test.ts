import { test } from "node:test";
import assert from "node:assert/strict";
import { labelStep, needsLabels } from "./label-status";

test("a loaded order is still to be labelled until every code was printed", () => {
  const line = { id: "x", description: "d", qty: { "la-fria": 3 }, links: { "la-fria": { code: "A", name: "a" } }, unit: "und" };
  const order = (over: object) => ({ lines: [line], stages: { "la-fria": "LOADED" }, adn_done: { "la-fria": { at: "2026-12-31T10:00:00.000Z", by: "x" } }, ...over }) as never;
  assert.equal(needsLabels(order({}), "la-fria"), true);
  assert.equal(needsLabels(order({ labels_printed: { "la-fria": { A: 3 } } }), "la-fria"), false);
  assert.equal(labelStep(order({ labels_printed: { "la-fria": { A: 3 } } }), "la-fria"), "stick");
  assert.equal(labelStep(order({ labels_printed: { "la-fria": { A: 3 } }, labels_stuck: { "la-fria": { at: "x", by: "x", employee_id: "1" } } }), "la-fria"), null);
  assert.equal(needsLabels(order({ adn_done: { "la-fria": { at: "2026-12-20T10:00:00.000Z", by: "x" } } }), "la-fria"), false);
  assert.equal(needsLabels(order({ stages: { "la-fria": "COUNTED" } }), "la-fria"), false);
});
