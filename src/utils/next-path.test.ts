import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "./next-path";

test("only paths of this app are followed after signing in", () => {
  assert.equal(safeNext("/la-fria/dashboard/pedidos/x/vincular"), "/la-fria/dashboard/pedidos/x/vincular");
  for (const bad of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"]) assert.equal(safeNext(bad), null);
});
