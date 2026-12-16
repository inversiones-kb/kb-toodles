import assert from "node:assert/strict";
import { test } from "node:test";
import { timeAmPm } from "./clock";

test("timeAmPm: Caracas clock, 12 hours, am / pm", () => {
  assert.equal(timeAmPm(new Date("2026-12-16T15:05:00Z")), "11:05 am");
  assert.equal(timeAmPm(new Date("2026-12-16T18:17:00Z")), "2:17 pm");
  assert.equal(timeAmPm(new Date("2026-12-16T04:30:00Z")), "12:30 am");
  assert.equal(timeAmPm(new Date("2026-12-16T16:00:00Z")), "12:00 pm");
  assert.equal(timeAmPm({ toDate: () => new Date("2026-12-17T01:10:00Z") }), "9:10 pm");
  assert.equal(timeAmPm("nope"), "--");
});
