import assert from "node:assert/strict";
import test from "node:test";
import { type Candidate, type FingerDeps, type FingerState, fingerLoop, fingerText, WAIT } from "./finger-flow";
import type { Identified } from "@/lib/reader";

const people: Candidate[] = [{ id: "juan", templates: ["t1"] }];

/** A loop over scripted answers: it stops itself when the script runs out, and records the states and the waits. */
function run(over: Partial<FingerDeps> & { script?: Identified[]; readyAnswers?: boolean[]; lists?: (Candidate[] | null)[] }) {
  const states: FingerState[] = [];
  const waits: number[] = [];
  const found: string[] = [];
  const calls = { templates: 0, identify: 0 };
  let stop = false;
  const script = [...(over.script ?? [])];
  const ready = [...(over.readyAnswers ?? [])];
  const lists = [...(over.lists ?? [])];
  const deps: FingerDeps = {
    ready: async () => (ready.length ? ready.shift()! : true),
    templates: async () => {
      calls.templates++;
      return lists.length ? lists.shift()! : people;
    },
    identify: async () => {
      calls.identify++;
      if (!script.length) {
        stop = true;
        return { id: null, reason: "timeout" };
      }
      return script.shift()!;
    },
    onState: (s) => states.push(s),
    onFound: async (id) => (found.push(id), true),
    pause: async (ms) => {
      waits.push(ms);
    },
    cancelled: () => stop,
    ...over,
  };
  return fingerLoop(deps).then(() => ({ states, waits, found, calls }));
}

test("a recognized finger is handed to the post and ends the loop", async () => {
  const r = await run({ script: [{ id: "juan" }] });
  assert.deepEqual(r.found, ["juan"]);
  assert.deepEqual(r.states, ["starting", "waiting"]);
  assert.equal(r.calls.identify, 1);
});

test("an unknown finger says so, waits a moment and asks again", async () => {
  const r = await run({ script: [{ id: null, reason: "nomatch" }, { id: "juan" }] });
  assert.deepEqual(r.states, ["starting", "waiting", "nomatch", "waiting"]);
  assert.deepEqual(r.waits, [WAIT.afterNoMatch]);
  assert.deepEqual(r.found, ["juan"]);
});

test("nobody at the pad (timeout) asks again right away, without any message", async () => {
  const r = await run({ script: [{ id: null, reason: "timeout" }, { id: null, reason: "timeout" }, { id: "juan" }] });
  assert.deepEqual(r.states.filter((s) => s !== "waiting"), ["starting"]);
  assert.deepEqual(r.waits, [WAIT.idle, WAIT.idle]);
});

test("without a reader it waits and tells the person to use their ID", async () => {
  const r = await run({ readyAnswers: [false, false, false, false, true], script: [{ id: "juan" }] });
  assert.deepEqual(r.states, ["starting", "no-reader", "no-reader", "waiting"]);
  assert.equal(r.calls.templates, 1, "templates are not read while there is no reader");
});

test("a reader that misses once or twice is not shown as disconnected", async () => {
  const r = await run({ readyAnswers: [false, false, true], script: [{ id: "juan" }] });
  assert.deepEqual(r.states, ["starting", "waiting"]);
  assert.deepEqual(r.waits, [WAIT.retryReady, WAIT.retryReady]);
});

test("a reader that dies in the middle of waiting is shown as no reader", async () => {
  const r = await run({ identify: async () => Promise.reject(new Error("reader 503")), cancelled: (() => { let n = 0; return () => n++ > 14; })() });
  assert.ok(r.states.includes("no-reader"));
});

test("a server that cannot be reached shows offline and tries the templates again", async () => {
  const r = await run({ lists: [null, people], script: [{ id: "juan" }] });
  assert.deepEqual(r.states, ["starting", "offline", "waiting"]);
  assert.deepEqual(r.waits, [WAIT.offline]);
});

test("a store with no fingerprints enrolled says so and looks again later", async () => {
  const r = await run({ lists: [[], people], script: [{ id: "juan" }] });
  assert.deepEqual(r.states, ["starting", "no-prints", "waiting"]);
  assert.equal(r.calls.templates, 2);
});

test("the loop asks the post for the templates every round: the post answers from memory, so there is no polling to the server", async () => {
  const r = await run({ script: [{ id: null, reason: "nomatch" }, { id: null, reason: "nomatch" }, { id: "juan" }] });
  assert.equal(r.calls.templates, 3);
});

test("a finger the post says to ignore (the person already on screen) keeps listening and shows nothing", async () => {
  const r = await run({ script: [{ id: "juan" }, { id: "juan" }], onFound: async (id) => (r2.push(id), "ignore") });
  assert.deepEqual(r2, ["juan", "juan"]);
  assert.ok(!r.states.includes("nomatch"));
  assert.equal(r.waits.filter((w) => w === WAIT.afterRejected).length, 0);
});
const r2: string[] = [];

test("a person the server refuses goes back to waiting instead of ending the loop", async () => {
  const r = await run({ script: [{ id: "ghost" }, { id: "juan" }], onFound: async (id) => id === "juan" });
  assert.deepEqual(r.states, ["starting", "waiting", "nomatch", "waiting"]);
});

test("cancelling stops it without calling the post", async () => {
  let n = 0;
  const r = await run({ script: [{ id: "juan" }], cancelled: () => n++ >= 2 });
  assert.deepEqual(r.found, []);
});

test("every state has a text", () => {
  for (const s of ["starting", "no-reader", "offline", "no-prints", "waiting", "nomatch"] as FingerState[]) assert.ok(fingerText(s).title.length > 0);
});
