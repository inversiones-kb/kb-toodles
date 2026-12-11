// Second pass over a department's families: puts them in real groups ("Bisturís", not "Cortes") and merges the
// ones that are the same article. Never touches what a person confirmed. Run it after product-families.ts finished.
//   npx tsx --env-file=.env.local scripts/product-consolidate.ts <la-fria|colon> <department digits>
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import { consolidateDepartment, readDepartment } from "../src/lib/product-families";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { buildInventory } from "../src/utils/inventory.utils";

const [branch, dept] = process.argv.slice(2);
if (!branch || !/^\d\d$/.test(dept ?? "")) throw new Error("usage: product-consolidate.ts <la-fria|colon> <NN>");

(async () => {
  const products = buildInventory(await adnQuery(branch as BusinessBranch, CATALOG_SQL), []).filter((p) => p.code.startsWith(dept));
  const was = (await readDepartment(branch as BusinessBranch, dept)).families.length;
  const d = await consolidateDepartment(branch as BusinessBranch, dept, products, (c) => console.log(`chunk ${c.n}/${c.of}: ${c.families} families`));
  console.log(`${branch} ${dept}: ${was} families -> ${d.families.length}, ${new Set(d.families.map((f) => f.group)).size} groups`);
  process.exit(0);
})();
