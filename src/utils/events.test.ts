import assert from "node:assert/strict";
import test from "node:test";
import { childrensDay, inOrderingSeason, upcomingEvent } from "./events";

test("Children's Day is the third Sunday of July", () => {
  assert.equal(childrensDay(2026), "2026-07-19");
  assert.equal(childrensDay(2027), "2027-07-18");
});

test("warns only the affected groups and only while the date is coming", () => {
  assert.match(upcomingEvent("Juguetería", "2026-12-07")!, /17 días para Navidad/);
  assert.match(upcomingEvent("Juguetería", "2027-06-20")!, /Día del Niño/);
  assert.equal(upcomingEvent("Navidad", "2027-06-20"), null);
  assert.equal(upcomingEvent("Juguetería", "2026-12-26"), null);
  assert.equal(upcomingEvent("Boxer", "2026-12-07"), null);
});

test("Christmas goods are only suggested while they are ordered", () => {
  assert.equal(inOrderingSeason("Navidad", "2026-10-15"), true);
  assert.equal(inOrderingSeason("Navidad", "2026-12-07"), false);
  assert.equal(inOrderingSeason("Navidad", "2027-03-01"), false);
  assert.equal(inOrderingSeason("Juguetería", "2026-12-07"), true);
});
