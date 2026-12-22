import assert from "node:assert/strict";
import test from "node:test";
import type { Identified } from "@/lib/reader";
import { type EnrollDeps, type EnrollState, enrollFlow, NEW_ID } from "./finger-enroll";

const others = [{ id: "juan", templates: ["j1"] }];

function run(over: Partial<EnrollDeps> & { caps?: string[]; ids?: Identified[] }) {
  const states: EnrollState[] = [];
  const saved: string[][] = [];
  const seen: { id: string }[][] = [];
  const caps = [...(over.caps ?? ["a", "b", "c", "d", "e", "f"])];
  const ids = [...(over.ids ?? [{ id: NEW_ID }])];
  const deps: EnrollDeps = {
    capture: async () => caps.shift() ?? "timeout",
    identify: async (c) => (seen.push(c), ids.shift() ?? { id: null, reason: "timeout" }),
    others: async () => others,
    save: async (t) => (saved.push(t), true),
    onState: (s) => states.push(s),
    pause: async () => {},
    cancelled: () => false,
    ...over,
  };
  return { deps, states, saved, seen, go: () => enrollFlow(deps) };
}

test("three captures, then the confirmation recognizes the new one: saved", async () => {
  const r = run({});
  assert.equal(await r.go(), "saved");
  assert.deepEqual(r.saved, [["a", "b", "c"]]);
  assert.equal(r.seen[0].length, 2, "the confirmation compares against everyone else AND the new templates");
});

test("the confirmation recognizes someone else: duplicate, nothing saved", async () => {
  const r = run({ ids: [{ id: "juan" }] });
  assert.equal(await r.go(), "duplicate");
  assert.equal(r.saved.length, 0);
});

test("a confirmation that matches nobody starts the captures over once, then saves", async () => {
  const r = run({ ids: [{ id: null, reason: "nomatch" }, { id: NEW_ID }] });
  assert.equal(await r.go(), "saved");
  assert.deepEqual(r.saved, [["d", "e", "f"]]);
  assert.ok(r.states.some((s) => s.kind === "retry"));
});

test("two bad rounds in a row: failed", async () => {
  const r = run({ caps: ["a", "b", "c", "d", "e", "f"], ids: [{ id: null, reason: "nomatch" }, { id: null, reason: "nomatch" }] });
  assert.equal(await r.go(), "failed");
  assert.equal(r.saved.length, 0);
});

test("a capture with nobody there is asked again, three times at most", async () => {
  const r = run({ caps: ["timeout", "a", "b", "c"] });
  assert.equal(await r.go(), "saved");
  const r2 = run({ caps: [] });
  assert.equal(await r2.go(), "failed");
});

test("nobody places a finger for the confirmation: failed, the captures are not repeated", async () => {
  const r = run({ ids: [] });
  assert.equal(await r.go(), "failed");
  assert.equal(r.states.filter((s) => s.kind === "capture").length, 3);
});

test("reader errors and an unreachable server end it without saving", async () => {
  assert.equal(await run({ capture: async () => Promise.reject(new Error("x")) }).go(), "no-reader");
  assert.equal(await run({ identify: async () => Promise.reject(new Error("x")) }).go(), "no-reader");
  assert.equal(await run({ others: async () => null }).go(), "offline");
});

test("the server refusing to save is an error, and cancelling stops it", async () => {
  assert.equal(await run({ save: async () => false }).go(), "error");
  assert.equal(await run({ cancelled: () => true }).go(), "cancelled");
});
