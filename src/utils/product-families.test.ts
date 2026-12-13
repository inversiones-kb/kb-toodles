import assert from "node:assert/strict";
import test from "node:test";
import { applyAnswer, byNameForBatches, mergeItems } from "./product-families";

const batch = ["a", "b", "c", "d"].map((code) => ({ code }));

test("a product the model forgot goes to review, never lost", () => {
  const { entries } = applyAnswer(batch, { familias: [{ nombre: "Foami carta", grupo: "Foami", codigos: ["a", "b"] }], por_revisar: [{ codigo: "c", motivo: "PQ?" }] }, []);
  assert.deepEqual(entries.map((e) => [e.c, e.f, e.s]), [["a", "Foami carta", "ai"], ["b", "Foami carta", "ai"], ["c", null, "review"], ["d", null, "review"]]);
  assert.equal(entries[2].n, "PQ?");
});

test("repeated and unknown codes do not create assignments; names differing by case or accents are one family", () => {
  const known = [{ name: "Foami 4 carta", group: "Foami" }];
  const { entries, families } = applyAnswer(
    batch,
    { familias: [{ nombre: "foami 4 cárta", codigos: ["a", "zzz"] }, { nombre: "Otra", codigos: ["a", "b"] }] },
    known,
  );
  assert.deepEqual(entries.map((e) => e.f), ["Foami 4 carta", "Otra", null, null]);
  assert.deepEqual(families.map((f) => f.name), ["Foami 4 carta", "Otra"]);
});

test("a confirmed product is never replaced by the model", () => {
  const saved = [{ c: "a", f: "X", s: "ok" as const }, { c: "b", f: null, s: "review" as const }];
  const merged = mergeItems(saved, [{ c: "a", f: "Y", s: "ai" }, { c: "b", f: "Z", s: "ai" }]);
  assert.deepEqual(merged.map((e) => [e.c, e.f, e.s]), [["a", "X", "ok"], ["b", "Z", "ai"]]);
});

test("batches keep similar names together, ignoring the IMP prefix", () => {
  assert.deepEqual(byNameForBatches([{ name: "IMP FOAMI B" }, { name: "FOAMI A" }, { name: "AFICHE" }]).map((p) => p.name), ["AFICHE", "FOAMI A", "IMP FOAMI B"]);
});

import { applyConsolidation } from "./product-families";

test("consolidation merges, regroups, and leaves what a person confirmed alone", () => {
  const d = {
    families: [
      { name: "Bisturí 9mm", group: "Cortes" },
      { name: "Bisturí pequeño", group: "Cortes" },
      { name: "Bisturí grande", group: "Cortes", ok: true },
      { name: "Tijeras", group: "Cortes" },
    ],
    items: [
      { c: "1", f: "Bisturí 9mm", s: "ai" as const },
      { c: "2", f: "Bisturí pequeño", s: "ai" as const },
      { c: "3", f: "Bisturí grande", s: "ok" as const },
      { c: "4", f: "Tijeras", s: "ai" as const },
    ],
  };
  const out = applyConsolidation(d, {
    familias: [
      { nombre: "bisturi 9mm", grupo: "Bisturís", fusionar_en: "Bisturí pequeño" },
      { nombre: "Bisturí pequeño", grupo: "Bisturís", fusionar_en: "Bisturí 9mm" }, // crossed merge: one direction wins, nothing is lost
      { nombre: "Bisturí grande", grupo: "Otro", fusionar_en: "Tijeras" }, // confirmed: untouched
      { nombre: "Tijeras", grupo: "Tijeras", fusionar_en: "No existe" }, // unknown target: ignored
    ],
  });
  assert.deepEqual(out.items.map((e) => e.f), ["Bisturí 9mm", "Bisturí 9mm", "Bisturí grande", "Tijeras"]);
  assert.deepEqual(out.families.map((f) => `${f.name}:${f.group}`), ["Bisturí 9mm:Bisturís", "Bisturí grande:Cortes", "Tijeras:Tijeras"]);
});

test("brand pass moves unconfirmed products inside the group and drops emptied families", async () => {
  const { applyBrandAnswer } = await import("@/utils/product-families");
  const d = {
    families: [{ name: "Calculadoras", group: "Calculadoras" }, { name: "Calc bolsillo", group: "Calculadoras" }],
    items: [{ c: "1", f: "Calculadoras", s: "ai" as const }, { c: "2", f: "Calculadoras", s: "ok" as const }, { c: "3", f: "Calc bolsillo", s: "ai" as const }],
  };
  const out = applyBrandAnswer(d, "Calculadoras", ["1", "2", "3"], { productos: [{ c: "1", familia: "Calculadora Offi-Esco" }, { c: "2", familia: "Calculadora Offi-Esco" }, { c: "3", familia: "Calculadora Offi-Esco" }, { c: "9", familia: "Otra" }] });
  assert.equal(out.items.find((e) => e.c === "2")!.f, "Calculadoras"); // confirmed stays
  assert.equal(out.items.find((e) => e.c === "1")!.f, "Calculadora Offi-Esco");
  assert.ok(!out.families.some((f) => f.name === "Calc bolsillo")); // emptied
  assert.ok(!out.families.some((f) => f.name === "Otra")); // not in this call
});
