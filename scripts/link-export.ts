// Writes the pending active Colón products, most sold first, each with its La Fría candidates, to a text file
// (default $CLAUDE_JOB_DIR/tmp/link-pending.txt) so Claude can read it in a session and decide the pairs.
//   npx tsx --env-file=.env.local scripts/link-export.ts [outfile]
import { writeFileSync } from "node:fs";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL, ENTRIES_SQL } from "@/lib/adn-inventory-queries";
import { readSuggestions } from "@/lib/link-suggestions";
import { readLinks } from "@/lib/product-links";
import { readSalesCache } from "@/lib/sales-cache";
import { pairKey } from "@/utils/assistant";
import { buildInventory, type InventoryProduct } from "@/utils/inventory.utils";
import { indexForShortlist, isActive, shortlist } from "@/utils/product-links.utils";

const group = (list: InventoryProduct[]) => {
  const m = new Map<string, InventoryProduct[]>();
  for (const p of list) m.set(pairKey(p.name), [...(m.get(pairKey(p.name)) ?? []), p]);
  return m;
};

async function main() {
  const load = async (b: "colon" | "la-fria") => buildInventory(await adnQuery(b, CATALOG_SQL), await adnQuery(b, ENTRIES_SQL));
  const [colon, fria] = await Promise.all([load("colon"), load("la-fria")]);
  const sales = (await readSalesCache("colon"))?.sales ?? {};
  const done = new Set((await readLinks()).flat().map((l) => l.codes.colon));
  const suggested = new Set((await readSuggestions()).map((s) => s.colon));
  const fb = group(fria);
  const cb = group(colon);
  const safe = (p: InventoryProduct) => {
    const key = pairKey(p.name);
    return fb.get(key)?.length === 1 && cb.get(key)?.length === 1 && fb.get(key)![0].price === p.price;
  };
  const pending = colon
    .filter((p) => !done.has(p.code) && !suggested.has(p.code) && !safe(p) && isActive(p, sales[p.code]))
    .sort((a, b) => (sales[b.code]?.n ?? 0) - (sales[a.code]?.n ?? 0));
  const index = indexForShortlist(fria);
  const lines: string[] = [];
  const auto: string[] = [];
  for (const p of pending) {
    const cands = shortlist(p, index, 6);
    // No product looks alike in La Fría: nothing to decide.
    if (!cands.length) auto.push(`${p.code}>-|media|nada parecido en La Fría`);
    else lines.push(`${p.code}|${p.name}|${p.price} => ${cands.map((o) => `${o.code}|${o.name}|${o.price}`).join(" ;; ")}`);
  }
  const file = process.argv[2] ?? `${process.env.CLAUDE_JOB_DIR}/tmp/link-pending.txt`;
  writeFileSync(file, lines.join("\n") + "\n");
  writeFileSync(file.replace(/\.txt$/, "-auto.txt"), auto.join("\n") + "\n");
  console.log(`${auto.length} sin candidatos (automáticos)`);
  console.log(`${lines.length} productos pendientes en ${file}`);
}

main();
