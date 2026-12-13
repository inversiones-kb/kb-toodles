import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL } from "@/lib/adn-inventory-queries";
import { readDepartment } from "@/lib/product-families";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { buildInventory } from "@/utils/inventory.utils";
import { cachedLinks } from "@/lib/product-links";
import { linkedTo } from "@/utils/link-index";
import { findFamilyGroupMismatches, findLinkedMismatches, findMisplaced, type MisplacedCase, type Placement } from "@/utils/product-misplaced";

/** Every department doc of a store, by department. */
async function departments(branch: BusinessBranch) {
  const snap = await adminDb!.collection("product_families").get();
  const ids = snap.docs.map((d) => d.id).filter((id) => id.startsWith(`${branch}_`));
  return Object.fromEntries(await Promise.all(ids.map(async (id) => [id.slice(branch.length + 1), await readDepartment(branch, id.slice(branch.length + 1))] as const)));
}

/**
 * Products that look filed in the wrong place: first the linked ones that sit in different groups in the two stores
 * (reliable), then, from the product's own name, those that say another family of this same store (only a hint).
 */
export async function misplacedFor(branch: BusinessBranch): Promise<MisplacedCase[]> {
  const other = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const [mine, theirs, products, links] = await Promise.all([
    departments(branch),
    departments(other),
    adnQuery(branch, CATALOG_SQL).then((rows) => buildInventory(rows, [])),
    cachedLinks(),
  ]);
  const pairs = products.flatMap((p) => {
    const twin = linkedTo(links, branch, p.code, other);
    return twin ? ([[p.code, twin]] as [string, string][]) : [];
  });
  const linked = findLinkedMismatches(products, mine, theirs, pairs);
  const seen = new Set(linked.map((c) => c.code));
  const known: Placement[] = [];
  for (const d of Object.values(mine)) for (const f of d.families) known.push({ family: f.name, group: f.group }, { family: f.group, group: f.group });
  // The other store's group names too: a group that only exists there ("Lentes de ciclismo") is where a product should go.
  for (const d of Object.values(theirs)) for (const f of d.families) known.push({ family: f.group, group: f.group });
  const byName = findMisplaced(products, mine, known).filter((c) => !seen.has(c.code));
  return [...linked, ...byName];
}

/** Families sitting in the wrong group (see findFamilyGroupMismatches), judged against the group names of both stores. */
export async function regroupFor(branch: BusinessBranch) {
  const [mine, theirs] = await Promise.all([departments(branch), departments(BUSINESS_BRANCHES.find((b) => b !== branch)!)]);
  const groups = [...Object.values(mine), ...Object.values(theirs)].flatMap((d) => d.families.map((f) => f.group));
  return findFamilyGroupMismatches(mine, groups);
}
