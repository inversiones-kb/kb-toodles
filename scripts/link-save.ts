// Saves suggestions decided in a session. File lines: colonCode>friaCode|alta|media|baja|reason  (friaCode "-" = no twin).
//   npx tsx --env-file=.env.local scripts/link-save.ts decisions.txt
import { readFileSync } from "node:fs";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL } from "@/lib/adn-inventory-queries";
import { writeSuggestions } from "@/lib/link-suggestions";
import type { LinkSuggestion } from "@/utils/product-links.utils";

async function main() {
  const codes = async (b: "colon" | "la-fria") => new Set((await adnQuery(b, CATALOG_SQL)).map((r) => String(r.code)));
  const [colon, fria] = await Promise.all([codes("colon"), codes("la-fria")]);
  const out: LinkSuggestion[] = [];
  for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
    const m = line.match(/^(\S+)>(\S+)\|(alta|media|baja)\|(.*)$/);
    if (!m) continue;
    const [, c, f, conf, why] = m;
    if (!colon.has(c) || (f !== "-" && !fria.has(f))) {
      console.log(`código desconocido, se omite: ${line}`);
      continue;
    }
    out.push({ colon: c, fria: f === "-" ? null : f, conf: conf as LinkSuggestion["conf"], why: why.trim().slice(0, 120) });
  }
  await writeSuggestions(out);
  console.log(`guardadas ${out.length} (${out.filter((s) => s.fria).length} con gemelo)`);
}

main();
