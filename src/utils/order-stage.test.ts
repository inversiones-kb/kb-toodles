import assert from "node:assert/strict";
import test from "node:test";
import { canCount, sampleState, wantsPhoto, derive, stageOf } from "./order-stage";
import type { OrderLine } from "@/validations/purchase-order.validations";

const line = (extra: Partial<OrderLine> = {}): OrderLine => ({ id: "a", description: "x", group: "g", links: {}, qty: { "la-fria": 3, colon: 2 }, unit: "doc", note: "", ...extra });
const at = { at: "2026-12-21T10:00:00Z", by: "Ana" };

test("a store goes from on its way to loaded as things happen in it", () => {
  const base = { lines: [line()] };
  assert.equal(stageOf(base, "la-fria"), "SENT");
  assert.equal(stageOf({ ...base, arrival: { "la-fria": at } }, "la-fria"), "ARRIVED");
  const counted = { lines: [line({ counted: { "la-fria": 3 } })], arrival: { "la-fria": at }, reception: { "la-fria": { ...at, done: true } } };
  assert.equal(stageOf(counted, "la-fria"), "COUNTED");
  assert.equal(stageOf({ ...counted, reviewed: { "la-fria": at } }, "la-fria"), "REVIEWED");
  assert.equal(stageOf({ ...counted, reviewed: { "la-fria": at }, adn_done: { "la-fria": at } }, "la-fria"), "LOADED");
});

test("asking for a recount takes a counted store back to the warehouse stage", () => {
  const o = { lines: [line({ counted: { "la-fria": 3 }, recount: { "la-fria": true } })], reception: { "la-fria": { ...at, done: true } } };
  assert.equal(stageOf(o, "la-fria"), "ARRIVED");
});

test("the order follows its most behind store, and one store never blocks the other's stage", () => {
  const o = { lines: [line({ counted: { "la-fria": 3 } })], arrival: { "la-fria": at }, reception: { "la-fria": { ...at, done: true } }, reviewed: { "la-fria": at } };
  const d = derive(o);
  assert.equal(d.stages["la-fria"], "REVIEWED");
  assert.equal(d.stages.colon, "SENT");
  assert.equal(d.status, "SENT");
});

test("an order that brings goods to one store follows that store only", () => {
  const o = { lines: [line({ qty: { "la-fria": 3 }, counted: { "la-fria": 3 } })], reception: { "la-fria": { ...at, done: true } } };
  assert.equal(derive(o).status, "COUNTED");
});

test("finishing locks the count; a recount opens only the lines asked for", () => {
  const line = { id: "a", recount: false };
  assert.equal(canCount(null, line), true);
  assert.equal(canCount({ done: true }, line), false);
  assert.equal(canCount({ done: true }, { id: "a", recount: true }), true);
  assert.equal(canCount({ done: false, redo: ["b"] }, line), false);
  assert.equal(canCount({ done: false, redo: ["a"] }, line), true);
});

test("a new upload answers the request for another photo", () => {
  assert.equal(wantsPhoto(line({}), "la-fria"), false);
  assert.equal(wantsPhoto(line({ rephoto: { "la-fria": "0" } }), "la-fria"), true);
  assert.equal(wantsPhoto(line({ rephoto: { "la-fria": "0" }, photo_at: { "la-fria": "2026-12-25" } }), "la-fria"), false);
});

test("a sample is only asked once sent", () => {
  assert.equal(sampleState(line({ asked: { "la-fria": "1" } }), "la-fria"), "none");
  assert.equal(sampleState(line({ set_aside: { "la-fria": 1 } }), "la-fria"), "chosen");
  assert.equal(sampleState(line({ set_aside: { "la-fria": 1 }, asked: { "la-fria": "1" } }), "la-fria"), "asked");
});
