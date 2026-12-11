// Asks the AI which La Fría product each unlinked, active Colón product is, and stores the suggestions in
// Firestore (product_link_suggestions) for the page /[branch]/dashboard/relaciones. Writes no links.
//   npx tsx --env-file=.env.local scripts/link-suggest.ts [--sample N] [--model claude-sonnet-5-5] [--dry]
// Without --sample it goes through every pending active product (a few thousand: about 100 calls, a few dollars on Sonnet).
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL, ENTRIES_SQL } from "@/lib/adn-inventory-queries";
import { writeSuggestions } from "@/lib/link-suggestions";
import { readLinks } from "@/lib/product-links";
import { readSalesCache } from "@/lib/sales-cache";
import { buildInventory, type InventoryProduct } from "@/utils/inventory.utils";
import { pairKey } from "@/utils/assistant";
import { indexForShortlist, isActive, shortlist, type LinkSuggestion } from "@/utils/product-links.utils";

const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1];
const SAMPLE = process.argv.includes("--sample") ? Number(arg("--sample")) : Infinity;
const MODEL = process.argv.includes("--model") ? arg("--model") : "claude-sonnet-5-5";
const PRICES: Record<string, [number, number]> = { "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
const BATCH = 10;

const SYSTEM = `Eres quien empareja el catálogo de dos tiendas de papelería y variedades en Venezuela. Para cada producto de Colón te doy candidatos de La Fría. Decide cuál es EXACTAMENTE el mismo producto físico, o ninguno.
Reglas:
- Los nombres de las dos tiendas se escriben distinto (abreviaturas, orden, "12D" = "12 DIGITOS", "REF"/"RF", "IMP" = importado, faltas de ortografía). Eso no los hace productos distintos.
- Son productos DISTINTOS si cambia la medida, tamaño, talla, cantidad, color, modelo o marca. Ante la duda, responde null: es mejor no unir que unir mal.
- La "P" al final del nombre es el precio (P3 = 3.000): no cuenta para decidir.
- En La Fría un mismo producto suele costar igual o más que en Colón, nunca menos: si el candidato es mucho más barato en La Fría, desconfía.
- No inventes códigos: usa solo los de la lista.
Cada producto de Colón va numerado [n]. Responde SOLO un arreglo JSON con un objeto por producto: {"n":número,"colon_nombre":"nombre de Colón copiado tal cual","fria":"código de La Fría o null","fria_nombre":"nombre del candidato copiado tal cual o null","conf":"alta|media|baja","why":"máximo 12 palabras"}.`;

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
  const fb = group(fria);
  const cb = group(colon);
  const safe = (p: InventoryProduct) => {
    const key = pairKey(p.name);
    return fb.get(key)?.length === 1 && cb.get(key)?.length === 1 && fb.get(key)![0].price === p.price;
  };

  const pending = colon
    .filter((p) => !done.has(p.code) && !safe(p) && isActive(p, sales[p.code]))
    .sort((a, b) => (sales[b.code]?.n ?? 0) - (sales[a.code]?.n ?? 0))
    .slice(0, SAMPLE);
  console.log(`${pending.length} productos activos por sugerir con ${MODEL}`);
  if (process.argv.includes("--dry")) return;

  const index = indexForShortlist(fria);
  const anthropic = createAnthropic();
  const out: LinkSuggestion[] = [];
  let tin = 0;
  let tout = 0;
  const run = async (i: number) => {
    const batch = pending.slice(i, i + BATCH);
    const prompt = batch
      .map((p, k) => {
        const cands = shortlist(p, index)
          .map((o) => `  - ${o.code} | ${o.name} | $${o.price} | stock ${o.stock}`)
          .join("\n");
        return `[${k + 1}] COLÓN ${p.name} | $${p.price} | stock ${p.stock}\n${cands || "  (sin candidatos)"}`;
      })
      .join("\n\n");
    try {
      const { text, usage } = await generateText({ model: anthropic(MODEL), system: SYSTEM, prompt, maxOutputTokens: 4000 });
      tin += usage.inputTokens ?? 0;
      tout += usage.outputTokens ?? 0;
      type Row = { n: number; colon_nombre: string; fria: string | null; fria_nombre: string | null; conf: LinkSuggestion["conf"]; why: string };
      const rows = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)) as Row[];
      const same = (a: string | null | undefined, b: string | undefined) => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();
      for (const r of rows) {
        const mine = batch[r.n - 1];
        const twin = r.fria ? fria.find((f) => f.code === r.fria) : null;
        // Only trust an answer that names the same product it was asked about, and a twin that really has that name.
        if (!mine || !["alta", "media", "baja"].includes(r.conf)) continue;
        if (r.fria && !(twin && same(r.fria_nombre, twin.name))) continue;
        out.push({ colon: mine.code, fria: r.fria, conf: r.conf, why: String(r.why ?? "").slice(0, 120) });
      }
    } catch (error) {
      console.log(`lote ${i / BATCH + 1} falló: ${error instanceof Error ? error.message.slice(0, 120) : error}`);
    }
    console.log(`${Math.min(i + BATCH, pending.length)}/${pending.length}`);
  };
  const starts = Array.from({ length: Math.ceil(pending.length / BATCH) }, (_, k) => k * BATCH);
  for (let k = 0; k < starts.length; k += 4) await Promise.all(starts.slice(k, k + 4).map(run));
  await writeSuggestions(out);
  const [pi, po] = PRICES[MODEL] ?? [0, 0];
  const colonNames = new Map(colon.map((p) => [p.code, p.name]));
  const friaNames = new Map(fria.map((p) => [p.code, p.name]));
  for (const s of out.slice(0, 40)) console.log(`${s.conf.padEnd(5)} ${colonNames.get(s.colon)}  =>  ${s.fria ? friaNames.get(s.fria) : "NINGUNO"}  (${s.why})`);
  console.log(`guardadas ${out.length}; con gemelo ${out.filter((s) => s.fria).length}; tokens ${tin}/${tout}; costo aprox US$${((tin * pi + tout * po) / 1e6).toFixed(2)}`);
}

main();
