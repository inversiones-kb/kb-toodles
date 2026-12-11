import { tool } from "ai";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { readFactors, readPrice } from "@/lib/price-change";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { type Card, matchProducts, type PriceItem } from "@/utils/assistant";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { linkedTo, type LinkIndex } from "@/utils/link-index";
import { distinctProducts, planPrice } from "@/utils/price-change";

// Price changes. Like draft orders, the tool only builds a card: /api/assistant/price writes when she taps.

type Catalog = (branch: BusinessBranch) => Promise<InventoryProduct[]>;
const branchName = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;
const otherThan = (b: BusinessBranch) => BUSINESS_BRANCHES.find((x) => x !== b)!;

export function priceTools(cards: Card[], catalog: Catalog, linksOf: () => Promise<LinkIndex>) {
  return {
    preparar_precio: tool({
      description:
        "Prepara el cambio de precio de UN producto (en el sistema de ventas, y el código P de su nombre). NO cambia nada: muestra una tarjeta y ella decide. Solo cuando pida cambiar un precio y diga la cifra.",
      inputSchema: z.object({
        producto: z.string().min(2).max(80).describe("Como ella lo nombra, o su código."),
        precio_nuevo: z.number().positive().describe("En pesos: 'doce mil' es 12000."),
        sucursal: z.enum(BUSINESS_BRANCHES).optional().describe("Solo si ella nombra una tienda."),
      }),
      execute: async ({ producto, precio_nuevo, sucursal }) => {
        const links = await linksOf();
        const stores = sucursal ? [sucursal] : BUSINESS_BRANCHES;
        // A bare code means that code in each store, even when they are different products.
        const code = /^\d{6}$/.test(producto.trim()) ? producto.trim() : null;
        const matches = await Promise.all(
          stores.map(async (branch) => {
            const all = await catalog(branch);
            return (code ? all.filter((p) => p.code === code) : matchProducts(all, producto)).map((p) => ({ ...p, branch }));
          }),
        );
        const found = matches.flat();
        const products = distinctProducts(found, links);
        if (!found.length || (!code && products.length > 1)) {
          return {
            problema: found.length ? "Hay varios productos que pueden ser: pregunta cuál, nombrando la tienda." : `No encontré "${producto}".`,
            opciones: found.slice(0, 8).map((p) => ({ sucursal: branchName(p.branch), codigo: p.code, nombre: p.name, precio: p.price })),
          };
        }
        const targets = found.map(({ branch, code }) => ({ branch, code }));
        let note = products.length > 1 ? "Ese código es un producto distinto en cada tienda: revisa el nombre antes de tocar." : "";
        if (!sucursal && targets.length === 1) {
          // Found in one store only: the other comes through its confirmed link, never a guess.
          const [{ branch, code: own }] = targets;
          const other = otherThan(branch);
          const twin = linkedTo(links, branch, own, other);
          if (twin) targets.push({ branch: other, code: twin });
          else note = twin === null ? `No se vende en ${branchName(other)}.` : `No está unido a un producto de ${branchName(other)}: allá no cambia.`;
        }

        const items: PriceItem[] = [];
        const problems: string[] = [];
        for (const t of targets) {
          const [now, factors] = await Promise.all([readPrice(t.branch, t.code), readFactors(t.branch)]);
          const plan = planPrice(now, factors, precio_nuevo);
          if ("problem" in plan) problems.push(`${branchName(t.branch)}: ${plan.problem}`);
          else items.push({ ...t, name: now.name, newName: plan.after.name, from: now.cop });
        }
        if (!items.length) return { problema: "No se preparó nada.", detalles: problems };
        // One card per store, each with its own button: she changes one, the other or both.
        note = [note, ...problems].filter(Boolean).join(" ");
        items.forEach((item, i) => cards.push({ type: "precio", id: randomUUID(), price: precio_nuevo, item, note: i === items.length - 1 ? note : "" }));
        return {
          preparado: "Una tarjeta por tienda. EL PRECIO TODAVÍA NO CAMBIÓ: ella debe tocar el botón de cada tienda que quiera cambiar.",
          precio_nuevo,
          tiendas: items.map((i) => ({ sucursal: branchName(i.branch), producto: i.name, precio_actual: i.from })),
          ...(note ? { nota: note } : {}),
        };
      },
    }),
  };
}
