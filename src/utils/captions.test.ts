import assert from "node:assert/strict";
import { test } from "node:test";
import { captionAt, captionChunks } from "./captions";

test("a long answer goes by in short subtitles, without losing words", () => {
  const text = "Por ahora solo tengo las cifras de Colón. En Colón entraron en diciembre unos ciento cuarenta y dos millones novecientos veintinueve mil cuatrocientos pesos.";
  const chunks = captionChunks(text, 60);
  assert.ok(chunks.length > 2 && chunks.every((c) => c.length <= 60));
  assert.equal(chunks.join(" "), text);
  assert.equal(captionAt(chunks, 0), 0);
  assert.equal(captionAt(chunks, chunks[0].length + 2), 1);
  assert.equal(captionAt(chunks, 10_000), chunks.length - 1);
  assert.deepEqual(captionChunks(""), []);
});
