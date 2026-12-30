// Creates ONE product in ADN, the same way the app does (src/lib/adn-product.ts). Owner approval for each real use.
//   npx tsx --env-file=.env.local scripts/adn-new-product.ts <branch> <dept> "<NAME>" <priceCOP>
import { createProduct } from "../src/lib/adn-product";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { CREATES_IN_ADN } from "../src/utils/new-products";

const [branch, dept, name, price] = process.argv.slice(2);
if (!CREATES_IN_ADN.includes(branch as BusinessBranch) || !/^\d{2}$/.test(dept ?? "") || !name || !(Number(price) > 0)) {
  throw new Error('uso: <la-fria> <departamento 2 cifras> "<NOMBRE>" <precio COP>');
}
createProduct(branch as BusinessBranch, dept, name, Number(price), `script_${Date.now()}`).then((p) => console.log(p));
