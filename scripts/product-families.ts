// Proposes product families for one department of one store, batch by batch, and saves them in Firestore
// (product_families). Only products not placed yet are sent; what a person confirmed is never touched. The ADN
// catalog is only read. Each batch costs a fraction of a cent (claude-haiku-5-5).
//   npx tsx --env-file=.env.local scripts/product-families.ts <la-fria|colon> <department digits, e.g. 01> [--seed]
// --seed adds the families the owner confirmed for Papelería (the foami sheets) as known vocabulary.
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import { classifyDepartment } from "../src/lib/product-families";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { buildInventory } from "../src/utils/inventory.utils";
import { byNameForBatches } from "../src/utils/product-families";

const [branch, dept] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!branch || !/^\d\d$/.test(dept ?? "")) throw new Error("usage: product-families.ts <la-fria|colon> <NN> [--seed]");

// Confirmed by the owner on 2026-12-11: the only real "foami" families (the other things that mention foami are other articles).
const FOAMI = ["Foami 4 carta", "Foami escarchado 4 carta", "Foami carta resma", "Foami escarchado carta", "Foami 70x90 liso", "Foami 70x90 escarchado", "Foami D/C", "Foami moldeable"];
const seed = process.argv.includes("--seed") && dept === "01" ? FOAMI.map((name) => ({ name, group: "Foami" })) : [];

(async () => {
  const all = buildInventory(await adnQuery(branch as BusinessBranch, CATALOG_SQL), []);
  const products = byNameForBatches(all.filter((p) => p.code.startsWith(dept)));
  console.log(`${products.length} products in ${branch} department ${dept}`);
  const { todo, failed } = await classifyDepartment(branch as BusinessBranch, dept, products, {
    seed,
    onBatch: (b) => console.log(`batch ${b.n}/${b.of}: ${b.placed} placed, ${b.review} to review, ${b.families} families so far, ${(b.ms / 1000).toFixed(1)} s, ${b.out} tokens out`),
  });
  console.log(`sent ${todo} products; batches that failed twice: ${failed.length}${failed.length ? ` (${failed.flat().length} products, run again to retry)` : ""}`);
  process.exit(0);
})();
