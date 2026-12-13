// Third pass: families by brand + type inside each group (no brand: by format). Never touches what a person confirmed.
//   npx tsx --env-file=.env.local scripts/product-brands.ts <la-fria|colon> <department digits>
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import { brandPass, readDepartment } from "../src/lib/product-families";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { buildInventory } from "../src/utils/inventory.utils";

const [branch, dept] = process.argv.slice(2);
if (!branch || !/^\d\d$/.test(dept ?? "")) throw new Error("usage: product-brands.ts <la-fria|colon> <NN>");

(async () => {
  const products = buildInventory(await adnQuery(branch as BusinessBranch, CATALOG_SQL), []).filter((p) => p.code.startsWith(dept));
  const was = (await readDepartment(branch as BusinessBranch, dept)).families.length;
  const d = await brandPass(branch as BusinessBranch, dept, products, (s) => console.log(`${s.group} ${s.n}/${s.of}: ${s.families} families`));
  console.log(`${branch} ${dept}: ${was} families -> ${d.families.length}, ${new Set(d.families.map((f) => f.group)).size} groups`);
  process.exit(0);
})();
