import { tool } from "ai";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { adminDb } from "@/config/firebase-admin";
import { STOCK_RULES } from "@/data/stockRules";
import { adnQuery } from "@/lib/adn";
import { PRODUCT_ENTRIES_SQL } from "@/lib/adn-inventory-queries";
import { familiesOf } from "@/lib/product-families";
import { reservedCodes } from "@/lib/reserved-codes";
import { MEMORY_COLLECTION, ORDERS_COLLECTION } from "@/lib/orders-db";
import { readFormat, saveFormat } from "@/lib/order-formats";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { ProductMemory } from "@/types/productMemory.types";
import { type Card, matchProducts, normalize, type ProposalRow } from "@/utils/assistant";
import { categoryName, type InventoryProduct } from "@/utils/inventory.utils";
import { linkedTo, type LinkIndex } from "@/utils/link-index";
import { applyChanges, type KnownUnit, type OrderChange, resolveQuantity, usualLot } from "@/utils/order-changes";
import { canonicalUnit, draftLabel, orderTotal, piecesPerUnit } from "@/utils/orders.utils";
import { nextCode, pickDepartment } from "@/utils/new-products";
import { groupName } from "@/utils/suggestions";
import type { OrderLine, PurchaseOrder } from "@/validations/purchase-order.validations";

// Draft orders. Nothing here writes: preparar_pedido only builds a card, and the changes are saved by
// /api/assistant/apply when she taps the button.

type Catalog = (branch: BusinessBranch) => Promise<InventoryProduct[]>;

const branchName = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;
const sucursal = z.enum(BUSINESS_BRANCHES).optional();

/** How a product was ordered before (our orders), else how it has arrived (the sales system's purchases). */
async function unitHistory(branch: BusinessBranch, code: string) {
  const memory = (await adminDb!.collection(MEMORY_COLLECTION).doc(`${branch}:${code}`).get()).data() as ProductMemory | undefined;
  const told = await readFormat(branch, code);
  const known: KnownUnit | null = memory?.unit ? { unit: memory.unit, pieces: memory.pieces_per_unit ?? null } : told?.unit ? { unit: told.unit, pieces: told.pieces } : null;
  const entries = await adnQuery(branch, PRODUCT_ENTRIES_SQL, [code]).catch(() => []);
  const quantities = entries.map((e) => Number(e.qty));
  return { known, memory, told, quantities, lot: usualLot(quantities) };
}

async function readDrafts() {
  const snap = await adminDb!.collection(ORDERS_COLLECTION).where("is_deleted", "==", false).get();
  return snap.docs
    .map((d) => ({ ...(d.data() as PurchaseOrder), id: d.id }))
    .filter((o) => o.status === "DRAFT")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** The draft's lines that answer to what she named. */
const linesNamed = (lines: OrderLine[], text: string) =>
  matchProducts(
    lines.map((line) => ({ code: Object.values(line.links).map((l) => l!.code).join(" "), name: [line.description, ...Object.values(line.links).map((l) => l!.name)].join(" "), line })),
    text,
  ).map((m) => m.line);

export function orderTools(cards: Card[], catalog: Catalog, linksOf: () => Promise<LinkIndex>) {
  return {
    como_se_pide: tool({
      description: "En qué unidad se pide un producto (docena, bulto, paquete...) y en qué cantidades ha llegado antes. Úsalo cuando hables de cuánto pedir de un producto concreto.",
      inputSchema: z.object({ producto: z.string().min(2).max(60), sucursal }),
      execute: async ({ producto, sucursal: asked }) => {
        const matches = await Promise.all(
          (asked ? [asked] : BUSINESS_BRANCHES).map(async (branch) => matchProducts(await catalog(branch), producto).map((p) => ({ ...p, branch }))),
        );
        const found = matches.flat();
        if (!found.length || found.length > 8) return { coincidencias: found.length, ejemplos: found.slice(0, 8).map((p) => `${p.name} (${branchName(p.branch)})`) };
        return Promise.all(
          found.map(async (p) => {
            const h = await unitHistory(p.branch, p.code);
            return {
              sucursal: branchName(p.branch),
              producto: p.name,
              quedan: p.stock,
              pedido_antes_como: h.known ? `${h.known.unit}${h.known.pieces ? ` de ${h.known.pieces} piezas` : ""}` : "todavía no hay pedidos guardados",
              ...(h.told ? { formato_guardado: `${h.told.label}: ${h.told.unit}${h.told.pieces ? ` de ${h.told.pieces} piezas` : ""}${h.told.cost ? `, costo $${h.told.cost}` : ""}${h.told.note ? `. ${h.told.note}` : ""}` } : {}),
              ultimas_llegadas_en_piezas: h.quantities,
              ...(h.lot && !h.known ? { parece_llegar: `por docenas, en lotes de ${h.lot} piezas (${h.lot / 12} docenas). Es una deducción, no un dato.` } : {}),
            };
          }),
        );
      },
    }),

    recordar_formato: tool({
      description:
        "Guarda cómo se pide un producto o toda su familia, cuando ELLA lo dice: unidad (docena, bulto, paquete, unidad...), piezas por unidad, costo de una unidad, o una nota de cómo se acostumbra pedir. Es memoria de la app, no un pedido. Guarda solo lo que dijo, nunca lo que deduzcas.",
      inputSchema: z.object({
        producto: z.string().min(2).max(80).describe("Un producto de la familia, como ella lo nombra o su código."),
        sucursal,
        unidad: z.string().max(20).optional(),
        piezas_por_unidad: z.number().positive().max(1_000_000).optional(),
        costo_por_unidad: z.number().positive().max(1e12).optional().describe("Costo en pesos de una unidad (un bulto, una docena...)."),
        nota: z.string().max(200).optional().describe("Costumbre de pedido que ella cuenta, en una frase."),
        solo_este_producto: z.boolean().optional().describe("true si ella dice que ESTE producto se pide distinto al resto de su familia."),
      }),
      execute: async ({ producto, sucursal: asked, unidad, piezas_por_unidad, costo_por_unidad, nota, solo_este_producto }) => {
        const found = (await Promise.all((asked ? [asked] : BUSINESS_BRANCHES).map(async (branch) => matchProducts(await catalog(branch), producto).map((p) => ({ ...p, branch }))))).flat();
        if (found.length !== 1) return { problema: found.length ? `"${producto}" coincide con varios productos: pregunta cuál.` : `No encontré "${producto}".`, ejemplos: found.slice(0, 6).map((p) => p.name) };
        if (!unidad && !piezas_por_unidad && !costo_por_unidad && !nota) return { problema: "No hay nada que guardar." };
        const saved = await saveFormat(found[0].branch, found[0].code, { unit: unidad ? canonicalUnit(unidad) : "", pieces: piezas_por_unidad ?? null, cost: costo_por_unidad ?? null, note: nota ?? "" }, !!solo_este_producto);
        return { guardado: `${saved.scope === "family" ? "Familia" : "Producto"} ${saved.label}`, unidad: saved.unit, piezas_por_unidad: saved.pieces, costo_por_unidad: saved.cost, nota: saved.note };
      },
    }),

    preparar_pedido: tool({
      description:
        "Prepara un cambio en un borrador de pedido (crearlo, agregar, cambiar o quitar productos, poner proveedor). NO guarda nada: muestra una tarjeta y ella decide. Un objeto por producto y sucursal.",
      inputSchema: z.object({
        pedido_nuevo: z.boolean().optional().describe("true si pide crear un pedido."),
        pedido: z.string().max(60).optional().describe("Referencia, proveedor o nombre del borrador que ella nombra."),
        proveedor: z.string().max(100).optional(),
        lineas: z
          .array(
            z.object({
              producto: z.string().min(2).max(80).describe("Como ella lo nombra, p. ej. 'boxer ck algodon talla s', o su código."),
              sucursal: sucursal.describe("Solo la tienda que ella dijo (o las dos si dijo 'cada una' o 'las dos'). Si no dijo tienda, omítela: no la rellenes ni repitas la línea para ambas."),
              cantidad: z.number().positive().max(1_000_000).optional(),
              unidad: z.string().max(20).optional().describe("docena, bulto, paquete, piezas... La que ella dijo, o la de la cifra de la que vienen hablando (si calculaste 216 piezas y pide 'esa cantidad', es piezas). Omitir solo si es un número suelto."),
              costo_por_unidad: z.number().positive().max(1e12).optional().describe("Costo en pesos de una de esas unidades."),
              quitar: z.boolean().optional(),
              nuevo: z.boolean().optional().describe("true SOLO si ella dice que es un producto nuevo que no existe en ninguna tienda. Necesita sucursal y departamento; la app le reserva el código."),
              departamento: z.string().max(40).optional().describe("Departamento del producto nuevo: su nombre o sus dos dígitos. Si ella no lo dijo, pregúntalo."),
            }),
          )
          .max(40),
      }),
      execute: async ({ pedido_nuevo, pedido, proveedor, lineas }) => {
        const drafts = await readDrafts();
        const listed = drafts.map((d) => `${draftLabel(d)} (${d.lines.length} productos)`);
        let draft: (typeof drafts)[number] | undefined;
        if (!pedido_nuevo) {
          if (pedido) {
            const wanted = normalize(pedido.replace("#", ""));
            draft = drafts.find((d) => [d.ref, d.supplier, draftLabel(d)].some((v) => v && normalize(v).includes(wanted)));
            if (!draft) return { problema: `No hay un borrador "${pedido}". Solo se cambian borradores.`, borradores: listed };
          } else {
            const holding = drafts.filter((d) => lineas.some((l) => linesNamed(d.lines, l.producto).length));
            draft = holding.length === 1 ? holding[0] : drafts.length === 1 ? drafts[0] : undefined;
            if (!draft && drafts.length) return { problema: "Hay varios borradores: pregunta en cuál, o si quiere uno nuevo.", borradores: listed };
          }
        }

        const lines = draft?.lines ?? [];
        const changes: OrderChange[] = [];
        const rows: ProposalRow[] = [];
        const problems: string[] = [];
        // The same product named for both stores goes on one line.
        const newIds = new Map<string, string>();
        const noUnit = new Set<string>();
        // Codes handed out in this call, so two new products of a department never get the same one.
        const handedOut = new Map<BusinessBranch, string[]>();

        for (const asked of lineas) {
          const mine = linesNamed(lines, asked.producto);
          if (mine.length > 1) {
            problems.push(`"${asked.producto}" coincide con varias filas del pedido: ${mine.map((l) => l.description).join(", ")}. Pregunta cuál.`);
            continue;
          }
          const line = mine[0];
          const lineBranches = line ? BUSINESS_BRANCHES.filter((b) => line.qty[b]) : [];

          if (asked.quitar) {
            if (!line) problems.push(`"${asked.producto}" no está en el pedido.`);
            else {
              changes.push({ action: "remove", lineId: line.id, branch: asked.sucursal });
              for (const b of asked.sucursal ? [asked.sucursal] : lineBranches) {
                rows.push({ name: line.description, branch: b, removed: true, before: { qty: line.qty[b] ?? 0, unit: line.unit, cost: line.cost ?? null } });
              }
            }
            continue;
          }

          if (asked.nuevo && !asked.sucursal) {
            problems.push(`"${asked.producto}" es nuevo: pregunta para qué tienda es (cada tienda lleva su propio código).`);
            continue;
          }
          if (!asked.sucursal && lineBranches.length > 1) {
            problems.push(`"${asked.producto}" está pedido para las dos tiendas: pregunta para cuál es el cambio.`);
            continue;
          }
          // Without a store: the one that has it. If both do, the quantity needs one, so ask.
          let branch = asked.sucursal ?? lineBranches[0];
          if (!branch) {
            const having = [];
            for (const b of BUSINESS_BRANCHES) {
              const hits = matchProducts(await catalog(b), asked.producto);
              if (hits.length) having.push({ b, names: hits.slice(0, 4).map((p) => p.name) });
            }
            if (having.length > 1) {
              problems.push(`"${asked.producto}" está en las dos tiendas: pregunta para cuál es. ${having.map((h) => `${branchName(h.b)}: ${h.names.join(", ")}`).join(". ")}.`);
              continue;
            }
            branch = having[0]?.b ?? BUSINESS_BRANCHES[0];
          }

          let product: { code?: string; name: string; group: string };
          let isNew = false;
          if (asked.nuevo && !line?.links[branch]) {
            const all = await catalog(branch);
            const prefixes = [...new Set(all.map((p) => p.code.slice(0, 2)))].sort().map((prefix) => ({ prefix, name: categoryName(branch, prefix) }));
            const dept = pickDepartment(asked.departamento, prefixes);
            if ("options" in dept) {
              problems.push(`"${asked.producto}" es nuevo: pregunta en qué departamento va. Opciones: ${dept.options.join(", ")}.`);
              continue;
            }
            const code = nextCode(dept.prefix, [...all.map((p) => p.code), ...(handedOut.get(branch) ?? [])], await reservedCodes(branch, dept.prefix).catch(() => []));
            if (!code) {
              problems.push(`El departamento ${dept.name} no tiene códigos libres.`);
              continue;
            }
            handedOut.set(branch, [...(handedOut.get(branch) ?? []), code]);
            product = { code, name: asked.producto.trim().toUpperCase(), group: dept.name };
            isNew = true;
          } else if (line?.links[branch]) product = { code: line.links[branch]!.code, name: line.links[branch]!.name, group: line.group };
          else {
            // A line that already has the other store's product takes its confirmed twin.
            const from = line && BUSINESS_BRANCHES.find((b) => b !== branch && line.links[b]);
            const twin = from ? linkedTo(await linksOf(), from, line.links[from]!.code, branch) : undefined;
            const all = await catalog(branch);
            const confirmed = twin ? all.filter((p) => p.code === twin) : [];
            const found = confirmed.length ? confirmed : matchProducts(all, asked.producto);
            if (found.length !== 1) {
              problems.push(
                found.length
                  ? `"${asked.producto}" coincide con ${found.length} productos en ${branchName(branch)}, pregunta cuál: ${found.slice(0, 8).map((p) => p.name).join(", ")}.`
                  : `No encontré "${asked.producto}" en ${branchName(branch)}.`,
              );
              continue;
            }
            product = { code: found[0].code, name: found[0].name, group: line?.group ?? groupName(found[0], STOCK_RULES[branch] ?? [], (prefix) => categoryName(branch, prefix)) };
          }

          const onLine = line ? { unit: line.unit, pieces: line.pieces_per_unit ?? null } : null;
          const history = onLine || isNew || !product.code ? null : await unitHistory(branch, product.code);
          const known = onLine ?? history?.known ?? null;
          const quantity = asked.cantidad ? resolveQuantity(asked.cantidad, asked.unidad, known, history?.lot ?? null) : null;
          if (asked.cantidad && !quantity) {
            const family = product.code ? (await familiesOf(branch, [product.code]).catch(() => null))?.get(product.code)?.family : undefined;
            const lot = history?.lot ? ` Antes ha llegado en lotes de ${history.lot} piezas.` : "";
            if (!family) problems.push(`Falta la unidad de "${product.name}": pregunta si son piezas, docenas, paquetes o bultos.${lot}`);
            else if (!noUnit.has(family)) {
              noUnit.add(family);
              problems.push(`Falta la unidad de la familia «${family}» (p. ej. "${product.name}"): pregunta UNA vez por esa familia, no por el grupo ni por cada producto: ¿unidad, docena, paquete o bulto? ¿De cuántas piezas?${lot}`);
            }
            continue;
          }
          if (!line && !quantity) {
            problems.push(`Falta la cantidad de "${product.name}".`);
            continue;
          }
          const unit = quantity?.unit ?? (asked.unidad ? canonicalUnit(asked.unidad) : line!.unit);
          const lineId = line?.id ?? newIds.get(normalize(asked.producto)) ?? randomUUID();
          newIds.set(normalize(asked.producto), lineId);
          const remembered = history?.memory?.last;
          changes.push({
            action: "set",
            lineId,
            branch,
            code: product.code,
            name: product.name,
            group: product.group,
            qty: quantity?.qty,
            unit,
            piecesPerUnit: quantity?.piecesPerUnit,
            cost: asked.costo_por_unidad ? asked.costo_por_unidad * (quantity?.costFactor ?? 1) : undefined,
            ...(isNew ? { newProduct: true } : {}),
          });
          const after = applyChanges(lines, changes).find((l) => l.id === lineId || (!!product.code && l.links[branch]?.code === product.code))!;
          const per = piecesPerUnit(after) ?? (canonicalUnit(after.unit) === "und" ? 1 : null);
          const had = line?.qty[branch];
          rows.push({
            name: product.name,
            branch,
            qty: after.qty[branch] ?? 0,
            unit: after.unit,
            pieces: per ? (after.qty[branch] ?? 0) * per : null,
            ...(isNew ? { newCode: product.code } : {}),
            cost: after.cost ?? null,
            ...(had ? { before: { qty: had, unit: line!.unit, cost: line!.cost ?? null } } : {}),
            // Only a hint on screen: it is not written to the order.
            ...(after.cost == null && remembered?.cost != null && canonicalUnit(history!.memory!.unit ?? "") === canonicalUnit(after.unit) ? { lastCost: remembered.cost } : {}),
          });
        }

        if (problems.length) return { problema: "No se preparó nada todavía.", detalles: problems };
        if (!changes.length && !proveedor) return { problema: "No hay nada que cambiar." };

        // Dated here in the store's time zone: the server runs in another one.
        const title = !draft
          ? "Pedido nuevo"
          : draft.ref || draft.supplier
            ? draftLabel(draft)
            : `del ${new Date(draft.created_at).toLocaleDateString("es-VE", { timeZone: "America/Caracas", day: "numeric", month: "long" })}`;
        const total = orderTotal(applyChanges(lines, changes));
        cards.push({ type: "propuesta", id: randomUUID(), orderId: draft?.id ?? null, title, supplier: proveedor, changes, rows, total });
        return {
          preparado: "Tarjeta lista. TODAVÍA NO SE GUARDÓ: ella debe tocar el botón.",
          pedido: title,
          ...(proveedor ? { proveedor } : {}),
          filas: rows.map((r) => ({ ...r, branch: branchName(r.branch) })),
          ...(total ? { costo_total_del_pedido: total } : {}),
        };
      },
    }),
  };
}
