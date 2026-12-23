import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { startMock } from "../../scripts/mock-reader";
import { captureTemplate, identifyFinger, matchTemplate, readerUp } from "@/lib/reader";

// The client the attendance page uses (src/lib/reader.ts) against the pretend reader, which speaks the contract of the tablet app.
// The real one is checked the same way by hand (adb forward + curl, see estacion-android/README.md).
const people = [
  { id: "juan", templates: ["mock:juan"] },
  { id: "maria", templates: ["mock:maria", "mock:maria-2"] },
];
let mock: Awaited<ReturnType<typeof startMock>> | null = null;
before(async () => {
  mock = await startMock({ port: 8099, waitMs: 400 }).catch(() => null);
});
after(() => mock?.close());

/** Places a finger once a request is waiting for it, like a person would. */
const place = async (who: string) => {
  for (let i = 0; i < 50 && !mock!.state.waiters.size; i++) await new Promise((r) => setTimeout(r, 10));
  [...mock!.state.waiters].forEach((w) => w(who));
};

test("the reader is up when plugged in and down when not", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  assert.equal(await readerUp(), true);
  mock.state.mode = "unplugged";
  assert.equal(await readerUp(), false);
  mock.state.mode = "ok";
});

test("enrolling takes one finger and gives its template", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  const [template] = await Promise.all([captureTemplate(), place("juan")]);
  assert.equal(template, "mock:juan");
});

test("identify names the person whose template matches", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  const [found] = await Promise.all([identifyFinger(people), place("maria")]);
  assert.deepEqual(found, { id: "maria" });
});

test("match compares a template already taken, with no finger", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  assert.equal(await matchTemplate("mock:maria", people), "maria");
  assert.equal(await matchTemplate("mock:nadie", people), null);
});

test("a finger that is nobody's is nomatch", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  const [found] = await Promise.all([identifyFinger(people), place("desconocido")]);
  assert.deepEqual(found, { id: null, reason: "nomatch" });
});

test("nobody at the reader is a timeout, not an error", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  assert.deepEqual(await identifyFinger(people), { id: null, reason: "timeout" });
});

test("with the reader unplugged identify fails (the page shows 'no reader')", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  mock.state.mode = "unplugged";
  await assert.rejects(identifyFinger(people));
  mock.state.mode = "ok";
});

test("a finger placed when nobody is waiting is dropped", async (t) => {
  if (!mock) return t.skip("port 8099 is busy");
  const r = await fetch("http://127.0.0.1:8099/_mock/finger", { method: "POST", body: JSON.stringify({ who: "juan" }) }).then((x) => x.json());
  assert.deepEqual(r, { taken: false });
});
