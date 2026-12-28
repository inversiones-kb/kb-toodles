import { anthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL } from "@/lib/adn-inventory-queries";
import { attachAliases } from "@/lib/product-aliases";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { buildInventory } from "@/utils/inventory.utils";
import { matchWords, ranker } from "@/utils/product-match";

const MODEL = "claude-haiku-5-5";

async function ask<T>(prompt: string): Promise<T> {
  const r = await generateText({ model: anthropic(MODEL), messages: [{ role: "user", content: prompt }] });
  return JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]) as T;
}
const chunks = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

/**
 * Up to three products for each invoice row memory knows nothing about: the model puts the supplier's words in the
 * store's words, code narrows the catalog by those words and by price, the model picks. Only suggestions, never applied.
 * `examples`: how rows were matched before. Rows with no answer are absent.
 */
export async function suggestProducts(branch: BusinessBranch, rows: { id: string; text: string; cost: number | null }[], examples: string[]) {
  const out = new Map<string, { code: string; name: string }[]>();
  if (!rows.length) return out;
  const catalog = await attachAliases(branch, buildInventory(await adnQuery(branch, CATALOG_SQL), []));
  const rank = ranker(catalog);
  const before = `Cómo se relacionaron antes otras filas:\n${examples.join("\n")}`;

  await Promise.all(
    chunks(rows, 12).map(async (batch) => {
      try {
        const said = await ask<{ filas: Record<string, string[]> }>(
          `Tienda en Venezuela. Sus proveedores escriben en facturas (muchos con palabras colombianas); el inventario usa otras palabras (p. ej. "moña" = "cola cabello").\n${before}\n\nLas filas salen de leer letra escrita a mano y pueden traer errores (p. ej. "condonga" es "candonga"): corrígelos en tus palabras. Para cada fila da hasta 6 palabras con las que buscarla en el inventario. Responde solo JSON {"filas":{"<n>":["palabra"]}}.\n${batch.map((r, i) => `${i}. ${r.text}`).join("\n")}`,
        );
        const candidates = batch.map((r, i) => {
          const words = [...new Set([...matchWords(r.text), ...matchWords((said.filas[i] ?? []).join(" "))])];
          // Mostly by price, plus a few by words alone: not every product keeps the usual margin.
          return [...new Set([...rank(words, r.cost, 35), ...rank(words, null, 10)])];
        });
        const picked = await ask<{ filas: Record<string, string[]> }>(
          `Eres la encargada de inventario de una tienda en Venezuela. Para cada fila de factura elige qué producto del inventario puede ser, entre sus candidatos. El precio de venta suele ser 1,7 veces el costo (casi siempre entre 1,5 y 2,1): muchos productos solo se distinguen por el precio. El precio sirve para ordenar entre productos del mismo tipo, no para descartar: incluye siempre el de nombre más directo aunque su margen sea distinto. El texto de la fila puede traer errores de lectura. ${before}\n\nResponde solo JSON {"filas":{"<n>":["código más probable","otro","otro"]}} con hasta 3 códigos, solo de productos que sean el mismo tipo de artículo que la fila (el precio no convierte otra cosa en candidato). No rellenes hasta 3: es mejor uno solo, o lista vacía, que uno que no es.\n\n${batch.map((r, i) => `FILA ${i}: ${r.text}${r.cost ? ` · costo ${Math.round(r.cost)} por unidad` : ""}\n${candidates[i].map((p) => `  ${p.code} ${p.name} · venta ${p.price}`).join("\n")}`).join("\n\n")}`,
        );
        batch.forEach((r, i) => {
          const found = [...new Set(picked.filas[i] ?? [])].flatMap((code) => candidates[i].filter((p) => p.code === code)).slice(0, 3);
          if (found.length) out.set(r.id, found.map((p) => ({ code: p.code, name: p.name })));
        });
      } catch (error) {
        // Those rows stay for her to choose; the reading itself is fine.
        console.error("Invoice suggestions failed", error);
      }
    }),
  );
  return out;
}
