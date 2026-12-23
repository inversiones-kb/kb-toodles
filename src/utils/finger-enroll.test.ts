import assert from "node:assert/strict";
import test from "node:test";
import { type EnrollDeps, type EnrollState, enrollFlow, NEW_ID } from "./finger-enroll";

const others = [{ id: "juan", templates: ["j1"] }];

// A fake reader: templates are plain strings; "same finger" means same first letter, and "j…" is Juan's.
const who = (t: string, c: { id: string; templates: string[] }[]) => c.find((x) => x.templates.some((u) => u[0] === t[0]))?.id ?? null;

function run(over: Partial<EnrollDeps> & { caps?: string[] }) {
  const states: EnrollState[] = [];
  const saved: string[][] = [];
  const asked: { id: string }[][] = [];
  const caps = [...(over.caps ?? ["a1", "a2", "a3"])];
  const deps: EnrollDeps = {
    capture: async () => caps.shift() ?? "timeout",
    match: async (t, c) => (asked.push(c), who(t, c)),
    others: async () => others,
    save: async (t) => (saved.push(t), true),
    onState: (s) => states.push(s),
    pause: async () => {},
    cancelled: () => false,
    ...over,
  };
  return { states, saved, asked, go: () => enrollFlow(deps) };
}

test("three captures of one finger, checked as they come, then saved: no extra placement", async () => {
  const r = run({});
  assert.equal(await r.go(), "saved");
  assert.deepEqual(r.saved, [["a1", "a2", "a3"]]);
  assert.equal(r.states.filter((s) => s.kind === "capture").length, 3);
  assert.equal(r.asked[0].length, 1, "the first one is compared only with everyone else");
  assert.equal(r.asked[2].length, 2, "the third also with the earlier captures of the same person");
});

test("a capture that is someone else's finger: duplicate, nothing saved", async () => {
  const r = run({ caps: ["j9"] });
  assert.equal(await r.go(), "duplicate");
  assert.equal(r.saved.length, 0);
  const late = run({ caps: ["a1", "a2", "j9"] });
  assert.equal(await late.go(), "duplicate");
  assert.equal(late.saved.length, 0);
});

test("a capture that is not the same finger as the earlier ones is asked again, and the bad one is not kept", async () => {
  const r = run({ caps: ["a1", "b1", "a2", "a3"] });
  assert.equal(await r.go(), "saved");
  assert.deepEqual(r.saved, [["a1", "a2", "a3"]]);
  assert.ok(r.states.some((s) => s.kind === "capture" && s.mismatch));
});

test("a capture with nobody there is asked again; three misses in a row is failed", async () => {
  assert.equal(await run({ caps: ["timeout", "a1", "a2", "a3"] }).go(), "saved");
  assert.equal(await run({ caps: [] }).go(), "failed");
  assert.equal(await run({ caps: ["a1", "b1", "c1", "d1"] }).go(), "failed");
});

test("reader errors and an unreachable server end it without saving", async () => {
  assert.equal(await run({ capture: async () => Promise.reject(new Error("x")) }).go(), "no-reader");
  assert.equal(await run({ match: async () => Promise.reject(new Error("x")) }).go(), "no-reader");
  assert.equal(await run({ others: async () => null }).go(), "offline");
});

test("the server refusing to save is an error, and cancelling stops it", async () => {
  assert.equal(await run({ save: async () => false }).go(), "error");
  assert.equal(await run({ cancelled: () => true }).go(), "cancelled");
});

test("the NEW_ID candidate is how the earlier captures are named", async () => {
  const r = run({});
  await r.go();
  assert.ok(r.asked[1].some((c) => c.id === NEW_ID));
});
