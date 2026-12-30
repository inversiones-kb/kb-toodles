import { anthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL } from "@/lib/adn-inventory-queries";
import { attachAliases } from "@/lib/product-aliases";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { buildInventory, categoryName } from "@/utils/inventory.utils";
import { MARKUP, matchWords, ranker } from "@/utils/product-match";

const MODEL = "claude-haiku-5-5";

async function ask<T>(prompt: string): Promise<T> {
  const r = await generateText({ model: anthropic(MODEL), messages: [{ role: "user", content: prompt }] });
  return JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]) as T;
}
const chunks = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

export type Suggestion = { options: { code: string; name: string }[]; /** The row in the inventory's words, to search by. */ search: string };
const MOST = 6;

/**
 * Up to six products for each invoice row memory knows nothing about: the model reads the whole invoice and puts each row
 * in the store's words and department, code narrows the catalog by those and by price, the model picks. Only suggestions,
 * never applied. `examples`: how rows were matched before. Rows with no answer are absent.
 */
export async function suggestProducts(
  branch: BusinessBranch,
  rows: { id: string; text: string; cost: number | null }[],
  examples: string[],
  /** `note`: the order's reference, in her words. `bought`: codes this supplier sold before. */
  invoice: { supplier: string; texts: string[]; note?: string; bought?: string[] },
) {
  const out = new Map<string, Suggestion>();
  if (!rows.length) return out;
  const catalog = await attachAliases(branch, buildInventory(await adnQuery(branch, CATALOG_SQL), []));
  const rank = ranker(catalog);
  const before = `Cómo se relacionaron antes otras filas:\n${examples.join("\n")}`;
  const departments = [...new Set(catalog.map((p) => p.code.slice(0, 2)))].sort().map((d) => `${d} ${categoryName(branch, d)}`).join(", ");
  // A row alone says little ("deportivos"): with the rest of the invoice it is clear what the supplier sells.
  const whole = `Proveedor: ${invoice.supplier || "sin nombre"}. Toda la factura: ${invoice.texts.slice(0, 80).join(" | ")}${invoice.note ? `\nLa administradora anotó sobre esta factura: "${invoice.note}"` : ""}`;
  // What this supplier sold before is what it most likely sells again, however it writes it today.
  const codes = new Set(invoice.bought);
  const bought = catalog.filter((p) => codes.has(p.code));
  const ranked = ranker(bought);

  await Promise.all(
    chunks(rows, 12).map(async (batch) => {
      try {
        const said = await ask<{ filas: Record<string, { palabras?: string[]; buscar?: string; departamento?: string }> }>(
          `Tienda en Venezuela. Sus proveedores escriben en facturas (muchos con palabras colombianas); el inventario usa otras palabras (p. ej. "moña" = "cola cabello") y casi siempre en singular.\nDepartamentos de la tienda: ${departments}.\n${before}\n\n${whole}\n\nLas filas salen de leer letra escrita a mano y pueden traer errores (p. ej. "condonga" es "candonga"): corrígelos. Lee cada fila junto con toda la factura: una fila que no dice qué artículo es suele ser del mismo tipo que las demás. Para cada fila da: "palabras" (hasta 6 para buscarla en el inventario), "buscar" (1 o 2 palabras en singular, como las escribe el inventario, que encuentren los productos de ese tipo, p. ej. "reloj estuche") y "departamento" (sus dos cifras). Responde solo JSON {"filas":{"<n>":{"palabras":[""],"buscar":"","departamento":""}}}.\n${batch.map((r, i) => `${i}. ${r.text}`).join("\n")}`,
        );
        const candidates = batch.map((r, i) => {
          const row = said.filas[i] ?? {};
          const words = [...new Set([...matchWords(r.text), ...matchWords([row.buscar ?? "", ...(row.palabras ?? [])].join(" "))])];
          // The department's products priced as expected, even if no word of the row is in their name.
          const expected = r.cost ? r.cost * MARKUP : null;
          const near = expected ? catalog.filter((p) => p.price > 0 && p.code.startsWith(row.departamento || "-")).sort((x, y) => Math.abs(Math.log(x.price / expected)) - Math.abs(Math.log(y.price / expected))) : [];
          const typed = matchWords(row.buscar ?? "");
          const same = typed.length ? catalog.filter((p) => matchWords(p.name).includes(typed[0])) : [];
          // Mostly by price, plus a few by words alone: not every product keeps the usual margin.
          return [...new Set([...rank(typed, r.cost, 25), ...rank(words, r.cost, 25), ...rank(words, null, 10), ...(bought.length > 40 ? ranked(words, r.cost, 25) : bought), ...near.filter((p) => same.includes(p)).slice(0, 15), ...near.slice(0, 10)])];
        });
        const picked = await ask<{ filas: Record<string, string[]> }>(
          `Eres la encargada de inventario de una tienda en Venezuela. Para cada fila de factura elige qué producto del inventario puede ser, entre sus candidatos. El precio de venta suele ser 1,7 veces el costo (casi siempre entre 1,5 y 2,1): muchos productos solo se distinguen por el precio. El precio sirve para ordenar entre productos del mismo tipo, no para descartar: incluye siempre el de nombre más directo aunque su margen sea distinto. El texto de la fila puede traer errores de lectura. ${before}\n\nResponde solo JSON {"filas":{"<n>":["código más probable","otro"]}} con hasta ${MOST} códigos, el más probable primero, solo de productos que sean el mismo tipo de artículo que la fila (el precio no convierte otra cosa en candidato). Si varios del mismo tipo tienen un precio igual de razonable, inclúyelos todos. No rellenes con cosas que no son: es mejor pocos, o lista vacía.\n\n${whole}\n\n${batch.map((r, i) => `FILA ${i}: ${r.text}${said.filas[i]?.buscar ? ` (con el resto de la factura: es "${said.filas[i].buscar}", departamento ${said.filas[i].departamento ?? "?"})` : ""}${r.cost ? ` · costo ${Math.round(r.cost)} por unidad` : ""}\n${candidates[i].map((p) => `  ${p.code} ${p.name} · venta ${p.price}${codes.has(p.code) ? " · ya comprado a este proveedor" : ""}`).join("\n")}`).join("\n\n")}`,
        );
        batch.forEach((r, i) => {
          const found = [...new Set(picked.filas[i] ?? [])].flatMap((code) => candidates[i].filter((p) => p.code === code)).slice(0, MOST);
          const words = matchWords(said.filas[i]?.buscar ?? "");
          while (words.length > 1 && !catalog.some((p) => words.every((w) => matchWords(p.name).includes(w)))) words.pop();
          const search = words.join(" ").slice(0, 80);
          if (found.length || search) out.set(r.id, { options: found.map((p) => ({ code: p.code, name: p.name })), search });
        });
      } catch (error) {
        // Those rows stay for her to choose; the reading itself is fine.
        console.error("Invoice suggestions failed", error);
      }
    }),
  );
  return out;
}
