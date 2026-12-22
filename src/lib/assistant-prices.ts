import { tool } from "ai";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { readFactors, readPrice } from "@/lib/price-change";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { type BatchPrice, type Card, matchProducts, normalize, type PriceItem } from "@/utils/assistant";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { linkedTo, type LinkIndex } from "@/utils/link-index";
import { draftLabel } from "@/utils/orders.utils";
import { distinctProducts, planPrice, pricesFromOrder } from "@/utils/price-change";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

// Price changes. Like draft orders, the tool only builds a card: /api/assistant/price writes when she taps.

type Catalog = (branch: BusinessBranch) => Promise<InventoryProduct[]>;
const branchName = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;
const otherThan = (b: BusinessBranch) => BUSINESS_BRANCHES.find((x) => x !== b)!;

export function priceTools(cards: Card[], catalog: Catalog, linksOf: () => Promise<LinkIndex>) {
  return {
    preparar_precios_pedido: tool({
      description:
        "Prepara los precios de venta de un pedido ya recibido (o rectificado): cada producto que llegó y tiene precio en el pedido. NO cambia nada: muestra UNA tarjeta con todos los precios y ella decide. Úsalo cuando pida poner o actualizar los precios de un pedido que llegó. No cambia costos.",
      inputSchema: z.object({ pedido: z.string().max(60).optional().describe("Referencia, proveedor o nombre del pedido recibido; omitir si hay uno solo.") }),
      execute: async ({ pedido }) => {
        const snap = await adminDb!.collection(ORDERS_COLLECTION).where("is_deleted", "==", false).get();
        const received = snap.docs
          .map((d) => ({ ...(d.data() as PurchaseOrder), id: d.id }))
          .filter((o) => ["ARRIVED", "COUNTED", "RECTIFIED", "LOADED"].includes(o.status))
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        const wanted = pedido ? normalize(pedido.replace("#", "")) : "";
        const found = wanted ? received.filter((o) => [o.ref, o.supplier, draftLabel(o)].some((v) => v && normalize(v).includes(wanted))) : received;
        if (found.length !== 1) {
          return { problema: found.length ? "Hay varios pedidos recibidos: pregunta cuál." : "No hay un pedido recibido con ese nombre.", pedidos: (found.length ? found : received).slice(0, 8).map(draftLabel) };
        }
        const order = found[0];
        const { wanted: asked, withoutPrice } = pricesFromOrder(order.lines);
        const rows: BatchPrice[] = [];
        const skipped: string[] = [];
        const factors = new Map<BusinessBranch, Awaited<ReturnType<typeof readFactors>>>();
        let same = 0;
        for (const w of asked.slice(0, 60)) {
          if (!factors.has(w.branch)) factors.set(w.branch, await readFactors(w.branch));
          const now = await readPrice(w.branch, w.code).catch(() => null);
          if (!now) {
            skipped.push(`${w.name} (${branchName(w.branch)}): no pude leer su precio en ADN`);
            continue;
          }
          const plan = planPrice(now, factors.get(w.branch)!, w.price);
          if ("problem" in plan) {
            if (plan.problem === "Ya tiene ese precio.") same++;
            else skipped.push(`${now.name} (${branchName(w.branch)}): ${plan.problem}`);
          } else rows.push({ branch: w.branch, code: w.code, name: now.name, newName: plan.after.name, nameNote: plan.nameNote, from: now.cop, price: w.price });
        }
        if (asked.length > 60) skipped.push(`${asked.length - 60} productos más: pídelo otra vez para el resto`);
        if (same) skipped.push(`${same} ya tenían ese precio`);
        if (withoutPrice) skipped.push(`${withoutPrice} llegaron sin precio de venta en el pedido`);
        if (!rows.length) return { problema: "No hay precios que cambiar en ese pedido.", detalles: skipped };
        const title = draftLabel(order);
        cards.push({ type: "precios", id: randomUUID(), title, rows, skipped });
        return { preparado: "Tarjeta lista. LOS PRECIOS TODAVÍA NO CAMBIARON: ella debe tocar el botón.", pedido: title, precios: rows.length, no_se_tocan: skipped };
      },
    }),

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
          else items.push({ ...t, name: now.name, newName: plan.after.name, nameNote: plan.nameNote, from: now.cop });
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
