// Same group, same name in both stores: renames only the obvious ones (equal once articles, accents, case and a
// trailing plural "s" are ignored). La Fría's name wins. Dry run unless --apply.
import { adminDb } from "../src/config/firebase-admin";
import { readDepartment, saveDepartment } from "../src/lib/product-families";
import { BUSINESS_BRANCHES, type BusinessBranch } from "../src/types/businessBranch.types";

const STOP = new Set(["de", "del", "la", "el", "los", "las", "y", "para"]);
const norm = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w)).sort().join(" ");

(async () => {
  const apply = process.argv.includes("--apply");
  const docs = new Map<string, Awaited<ReturnType<typeof readDepartment>>>();
  const names = new Map<BusinessBranch, Map<string, Set<string>>>(); // branch -> norm -> names
  for (const branch of BUSINESS_BRANCHES) {
    const snap = await adminDb!.collection("product_families").get();
    names.set(branch, new Map());
    for (const d of snap.docs.filter((x) => x.id.startsWith(`${branch}_`))) {
      const dept = d.id.slice(branch.length + 1);
      const dep = await readDepartment(branch, dept);
      docs.set(d.id, dep);
      for (const f of dep.families) {
        const m = names.get(branch)!;
        m.set(norm(f.group), (m.get(norm(f.group)) ?? new Set()).add(f.group));
      }
    }
  }
  const fria = names.get("la-fria")!;
  const rename = new Map<string, string>(); // colon name -> la fria name
  for (const [n, set] of names.get("colon")!) {
    const target = fria.get(n);
    if (!target || target.size !== 1) continue; // only when La Fría has ONE spelling of it
    const to = [...target][0];
    for (const from of set) if (from !== to && to !== "Medias tobillera") rename.set(from, to);
  }
  for (const [from, to] of rename) console.log(`Colón: "${from}" -> "${to}"`);
  console.log(`${rename.size} renames`);
  if (apply) {
    for (const [id, dep] of docs) {
      if (!id.startsWith("colon_")) continue;
      let changed = false;
      for (const f of dep.families) if (rename.has(f.group)) { f.group = rename.get(f.group)!; changed = true; }
      if (changed) await saveDepartment("colon", id.slice(6), dep);
    }
    console.log("applied");
  }
  process.exit(0);
})();
