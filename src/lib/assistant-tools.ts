import { tool } from "ai";
import { z } from "zod";
import { STOCK_RULES } from "@/data/stockRules";
import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL, ENTRIES_SQL, salesRangeSql } from "@/lib/adn-inventory-queries";
import { moneyTools } from "@/lib/assistant-money";
import { orderTools } from "@/lib/assistant-orders";
import { priceTools } from "@/lib/assistant-prices";
import { inTransit } from "@/lib/in-transit";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { cachedLinks } from "@/lib/product-links";
import { familiesOf, groupsOf } from "@/lib/product-families";
import { readSalesCache } from "@/lib/sales-cache";
import { readDayShifts } from "@/lib/today";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { StockOverride } from "@/types/stockOverride.types";
import { attachAliases } from "@/lib/product-aliases";
import { debtTools } from "@/lib/assistant-debts";
import { type Card, matchProducts, mergeByBranch, normalize, type SalesItem, variants } from "@/utils/assistant";
import { caracasDay } from "@/utils/checkout.utils";
import { inOrderingSeason } from "@/utils/events";
import { buildInventory, categoryName, type InventoryProduct } from "@/utils/inventory.utils";
import { linkedTo, withTwins } from "@/utils/link-index";
import { belowMinimum, weeklyPace } from "@/utils/stock-minimums";
import { groupName, suggest, suggestGroups } from "@/utils/suggestions";
import { bankCrosses, crossText, signedBs, signedCop } from "@/utils/today";
import { ORDER_STATUS_MAP, type OrderStatus } from "@/validations/purchase-order.validations";

// What the assistant can look up. Nothing here writes (draft orders and price changes are only proposed, see assistant-orders.ts and assistant-prices.ts). Each tool returns a short
// answer for the model and pushes a card with the full figures for the screen.

const CARD_ROWS = 60;
const MODEL_ROWS = 15;
const MAX_SALES_CODES = 300;

const branchName = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;
const sucursal = z.enum(BUSINESS_BRANCHES).optional().describe("Sucursal. Omitir para la que corresponda.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const cache = new Map<string, { at: number; products: Promise<InventoryProduct[]> }>();
/** Reused for a few minutes within one server instance. */
function cached(key: string, load: () => Promise<InventoryProduct[]>) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3 * 60_000) return hit.products;
  const products = load();
  cache.set(key, { at: Date.now(), products });
  products.catch(() => cache.delete(key));
  return products;
}
/** The branch's live catalog: names, prices, stock. */
const catalog = (branch: BusinessBranch) => cached(branch, async () => attachAliases(branch, buildInventory(await adnQuery(branch, CATALOG_SQL), [])));
/** Same, with each product's last purchase: much slower, only for the stock tools. */
const catalogWithEntries = (branch: BusinessBranch) =>
  cached(`${branch}:entries`, async () => {
    const [c, e] = await Promise.all([adnQuery(branch, CATALOG_SQL), adnQuery(branch, ENTRIES_SQL)]);
    return attachAliases(branch, buildInventory(c, e));
  });

/** Runs `work` for each branch; a store whose server is off is reported, not fatal. */
async function perBranch<T>(branches: readonly BusinessBranch[], work: (branch: BusinessBranch) => Promise<T>) {
  const results = await Promise.allSettled(branches.map(work));
  const ok: { branch: BusinessBranch; value: T }[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") ok.push({ branch: branches[i], value: r.value });
    else {
      console.error("Assistant lookup failed", branches[i], r.reason);
      failed.push(branchName(branches[i]));
    }
  });
  return { ok, failed };
}
const note = (failed: string[]) => (failed.length ? { aviso: `No respondió el servidor de ${failed.join(" y ")}` } : {});

const departmentOf = (branch: BusinessBranch) => (prefix: string) => categoryName(branch, prefix);

/** A product belongs to what she named: by its own name, its group or its department. */
function inNamed(branch: BusinessBranch, products: InventoryProduct[], named: string) {
  const byName = new Set(matchProducts(products, named).map((p) => p.code));
  const wanted = variants(normalize(named.trim()));
  const rules = STOCK_RULES[branch] ?? [];
  return (p: InventoryProduct) => {
    if (byName.has(p.code)) return true;
    const names = [groupName(p, rules, departmentOf(branch)), categoryName(branch, p.code.slice(0, 2))].map(normalize);
    return names.some((n) => wanted.some((w) => n.startsWith(w)));
  };
}

/** Minimums, sales and orders on the way: what the "Por pedir" page combines. */
async function stockPicture(branch: BusinessBranch) {
  if (!adminDb) throw new Error("Firestore unavailable");
  const [products, cache, overridesSnap] = await Promise.all([
    catalogWithEntries(branch),
    readSalesCache(branch),
    adminDb.collection("stock_overrides").where("branch", "==", branch).get(),
  ]);
  if (!cache) throw new Error("No sales cache yet");
  const overrides = Object.fromEntries(overridesSnap.docs.map((d) => [d.data().code, d.data() as StockOverride]));
  const rows = belowMinimum(products, STOCK_RULES[branch] ?? [], { sales: cache.sales, overrides });
  return { products, rows, sales: cache.sales };
}

async function readOrders() {
  if (!adminDb) throw new Error("Firestore unavailable");
  const snap = await adminDb
    .collection(ORDERS_COLLECTION)
    .where("is_deleted", "==", false)
    .select("ref", "supplier", "status", "line_count", "diff_count", "product_keys", "created_at", "updated_at", "sent_at", "received_at")
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string; status: OrderStatus; updated_at: string });
}

/** What is worth ordering now in one store: the same inputs for the chat and the morning count. */
async function restockSetup(branch: BusinessBranch, grupo?: string, texto?: string) {
  const rules = STOCK_RULES[branch] ?? [];
  if (!adminDb) throw new Error("Firestore unavailable");
  const [{ products, rows, sales }, pending, orders, snooze] = await Promise.all([
    stockPicture(branch),
    inTransit(branch).catch(() => null),
    readOrders(),
    adminDb.collection("order_snooze").doc(branch).get(),
  ]);
  const inDrafts = orders
    .filter((o) => o.status === "DRAFT")
    .flatMap((o) => (o.product_keys as string[] | undefined) ?? [])
    .filter((k) => k.startsWith(`${branch}:`))
    .map((k) => k.slice(branch.length + 1));
  const snoozed = Object.entries((snooze.data()?.items ?? {}) as Record<string, number>)
    .filter(([, until]) => until > Date.now())
    .map(([code]) => code);
  const today = caracasDay(new Date());
  // Her own grouping first (what she would order together: 'Bisturís', 'Lentes de lectura'), else the old rule groups.
  const families = await groupsOf(branch, rows.map((r) => r.product.code)).catch(() => new Map<string, string>());
  const group = (p: InventoryProduct) => families.get(p.code) ?? groupName(p, rules, departmentOf(branch));
  const wantedGroup = grupo ? variants(normalize(grupo.trim())) : [];
  // Built once: inNamed scans the whole catalog, so calling it per row made a group lookup take 20+ seconds.
  const named_ = grupo ? inNamed(branch, products, grupo) : null;
  const keep = named_
    ? (p: InventoryProduct) => named_(p) || wantedGroup.some((w) => normalize(group(p)).startsWith(w))
    : (p: InventoryProduct) => inOrderingSeason(p.code, today);
  // A named product ('lentes') ignores the season: she asked for it. Only products that sell reach `rows`, so no dormant ones.
  const named = texto ? new Set(matchProducts(rows.map((r) => r.product), texto).map((p) => p.code)) : null;
  return {
    pending,
    group,
    rows: rows.filter((r) => (named ? named.has(r.product.code) : keep(r.product))),
    options: { sales, pending: pending ?? {}, skip: new Set([...snoozed, ...inDrafts]) },
  };
}

/** How many products are worth ordering in a store, how many are out of stock, and the 3 most urgent groups. */
export async function restockCount(branch: BusinessBranch) {
  const { rows, options, group } = await restockSetup(branch);
  const found = suggest(rows, options);
  const byGroup = new Map<string, { total: number; score: number }>();
  for (const { suggestion: x } of found) {
    const g = byGroup.get(group(x.product)) ?? { total: 0, score: 0 };
    byGroup.set(group(x.product), { total: g.total + 1, score: g.score + x.score });
  }
  const top = [...byGroup].sort(([, a], [, b]) => b.score - a.score).slice(0, 3).map(([name, g]) => ({ name, total: g.total }));
  return { total: found.length, out: found.filter((f) => f.suggestion.product.stock <= 0).length, top };
}

export function assistantTools(cards: Card[], arming = false) {
  const both = (b?: BusinessBranch) => (b ? [b] : BUSINESS_BRANCHES);

  return {
    ...moneyTools(cards),
    ...debtTools(cards),
    ...orderTools(cards, catalog, cachedLinks),
    ...priceTools(cards, catalog, cachedLinks),

    cajas: tool({
      description: "No sirve para saber cuánto dinero ha entrado o llevan las cajas (para eso, entradas). Turnos de caja de las dos tiendas: quién la tuvo, horas y si cuadra. Sin fecha trae lo último conciliado (ayer, y hoy si ya hay algo). Los turnos de hoy se concilian en la madrugada siguiente y no se listan.",
      inputSchema: z.object({
        fecha: day.optional(),
        incluir_abiertas: z.boolean().optional().describe("Solo si pregunta quién está en caja ahora."),
      }),
      execute: async ({ fecha, incluir_abiertas }) => {
        const days = fecha ? [fecha] : [caracasDay(new Date()), caracasDay(new Date(Date.now() - 864e5))];
        const result = [];
        for (const d of days) {
          const isToday = d === caracasDay(new Date());
          const shifts = (await readDayShifts(d))
            // Today's unreconciled registers are only noise; from past days they mean something was left undone.
            .filter((s) => incluir_abiertas || !isToday || s.status === "CHECKED")
            .sort((a, b) => a.branch.localeCompare(b.branch) || a.checkout_number - b.checkout_number);
          if (!shifts.length && !fecha) continue;
          if (shifts.length) cards.push({ type: "cajas", day: d, shifts });
          const off = (s: (typeof shifts)[number]) => s.balanced === false || s.bank.length > 0;
          result.push({
            fecha: d,
            // Written out here: the model guesses weekdays wrong.
            dia: new Date(`${d}T12:00:00Z`).toLocaleDateString("es-VE", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }),
            resumen: BUSINESS_BRANCHES.map((b) => {
              const mine = shifts.filter((s) => s.branch === b);
              const checked = mine.filter((s) => s.status === "CHECKED");
              // Picked here so the model doesn't have to compare amounts.
              const cash = checked.filter((s) => s.balanced === false).sort((x, y) => (x.diff ?? 0) - (y.diff ?? 0));
              const worst = (s: (typeof cash)[number] | undefined) => s && `${s.short}, caja ${s.checkout_number}: ${signedCop(s.diff ?? 0)}`;
              return {
                sucursal: branchName(b),
                turnos: mine.length,
                abiertas: mine.filter((s) => s.status !== "CHECKED" && !s.closed).length,
                cerradas_sin_revisar: mine.filter((s) => s.status !== "CHECKED" && s.closed).length,
                cuadran: checked.filter((s) => !off(s)).length,
                descuadrados: checked.filter(off).length,
                mayor_faltante_efectivo: worst(cash.find((s) => (s.diff ?? 0) < 0)),
                mayor_sobrante_efectivo: worst(cash.findLast((s) => (s.diff ?? 0) > 0)),
                posibles_cruces: bankCrosses(mine).map(crossText),
                punto_y_pago_movil: checked.flatMap((s) => s.bank.map((x) => `${s.short}, caja ${s.checkout_number}: ${x.label} ${signedBs(x.diff)}`)),
              };
            }),
            turnos: shifts.map((s) => ({
              sucursal: branchName(s.branch),
              caja: s.checkout_number,
              cajero: s.short,
              abrio: s.opened,
              cerro: s.closed,
              estado:
                s.status !== "CHECKED"
                  ? s.closed ? "cerrada, sin revisar todavía" : "abierta"
                  : off(s) ? "descuadrada" : "cuadra",
              nota_punto: s.punto_day
                ? `El lote del punto es de la caja en el día completo (${s.punto_day.shifts} turnos): el descuadre del punto es de la caja y todos sus cajeros del día, no solo de quien lo registró. Día: cajeros ${signedBs(s.punto_day.own).replace(/^[+-]/, "")}, sistema ${signedBs(s.punto_day.adn).replace(/^[+-]/, "")}, diferencia ${signedBs(s.punto_day.diff)}.`
                : undefined,
              diferencias: [
                ...(s.balanced === false ? [`efectivo ${signedCop(s.diff ?? 0)}`] : []),
                ...s.bank.map((x) => `${x.label} ${signedBs(x.diff)}`),
              ],
            })),
          });
        }
        return result;
      },
    }),

    productos: tool({
      description: "Existencias y precio (pesos) de un producto o de un grupo por palabras del nombre o código, p. ej. 'foamis' o 'lapiz mongol'. Si ella dice el precio ('de 1000', 'de mil'), ponlo como número en el texto: 'foami carta 1000'. Sin sucursal trae las dos tiendas, una al lado de la otra; pásala solo si ella nombró una. Si no encuentra nada, no le digas todavía que no hay: busca otra vez con otro nombre del mismo producto (pantalón de dama: 'jean dama'; franela: 'camiseta') o con menos palabras, y dile con qué nombre lo hallaste.",
      inputSchema: z.object({
        texto: z.string().min(2).max(60),
        sucursal,
        incluir_sin_movimiento: z.boolean().optional().describe("true solo si ella pide ver también los agotados que no se venden hace meses."),
      }),
      execute: async ({ texto, sucursal: only, incluir_sin_movimiento }) => {
        const [links, searched] = await Promise.all([cachedLinks(), perBranch(both(only), async (b) => {
          const [all, sales] = await Promise.all([catalog(b), readSalesCache(b).then((c) => c?.sales ?? null).catch(() => null)]);
          return { all, matched: matchProducts(all, texto), sales };
        })]);
        const { failed } = searched;
        // A code that exists in both stores means those two products, not their linked twins.
        const codeInBoth = /^\d{6}$/.test(texto.trim()) && searched.ok.length > 1 && searched.ok.every((r) => r.value.matched.length);
        const full = withTwins<InventoryProduct>(
          codeInBoth ? new Map() : links,
          Object.fromEntries(searched.ok.map(({ branch, value }) => [branch, value.matched])),
          Object.fromEntries(searched.ok.map(({ branch, value }) => [branch, value.all])),
        );
        // Out of stock and not sold in 6 months: discontinued, only noise. Hidden unless she asks (and counted, so she knows).
        const hidden: Partial<Record<BusinessBranch, number>> = {};
        const ok = searched.ok.map(({ branch, value }) => {
          const sales = value.sales;
          const all = full[branch]!;
          const keep = incluir_sin_movimiento || !sales ? all : all.filter((p) => p.stock > 0 || (sales[p.code]?.n ?? 0) >= 1);
          // What sells most first, so the sample and the card show what matters.
          if (sales) keep.sort((a, b) => (sales[b.code]?.u ?? 0) - (sales[a.code]?.u ?? 0));
          hidden[branch] = all.length - keep.length;
          return { branch, value: keep };
        });
        const items = mergeByBranch(ok.flatMap(({ branch, value }) => value.map((p) => ({ ...p, branch }))), links);
        // Her groups and families, so a long list opens as accordions instead of one endless column.
        const shown = items.slice(0, 150); // collapsed by group, so many rows stay clean
        const firstBranch = (p: (typeof shown)[number]) => BUSINESS_BRANCHES.find((b) => p.stock[b] !== undefined);
        await Promise.all(
          BUSINESS_BRANCHES.map(async (b) => {
            const mine = shown.filter((p) => firstBranch(p) === b);
            const info = await familiesOf(b, mine.map((p) => p.code)).catch(() => new Map<string, { family: string; group: string }>());
            for (const p of mine) Object.assign(p, info.get(p.code));
          }),
        );
        if (items.length) cards.push({ type: "productos", title: texto, total: items.length, items: shown });
        return {
          filas_juntando_las_dos_tiendas: items.length,
          productos_por_tienda: Object.fromEntries(ok.map(({ branch, value }) => [branchName(branch), value.length])),
          ...(Object.values(hidden).some(Boolean) ? { ocultos_agotados_sin_ventas_en_6_meses: Object.fromEntries(ok.map(({ branch }) => [branchName(branch), hidden[branch] ?? 0])) } : {}),
          existencias_totales: Object.fromEntries(ok.map(({ branch, value }) => [branchName(branch), value.reduce((s, p) => s + p.stock, 0)])),
          muestra: items.slice(0, MODEL_ROWS),
          ...note(failed),
        };
      },
    }),

    ventas: tool({
      description: "Unidades vendidas de un producto o grupo entre dos fechas (ambas incluidas), por sucursal y por mes.",
      inputSchema: z.object({ texto: z.string().min(2).max(60), desde: day, hasta: day, sucursal }),
      execute: async ({ texto, desde, hasta, sucursal: only }) => {
        // With both stores, a linked product counts in the two even if only one name matches.
        const [links, catalogs] = await Promise.all([cachedLinks(), perBranch(both(only), catalog)]);
        const everything = Object.fromEntries(catalogs.ok.map(({ branch, value }) => [branch, value]));
        const matched = withTwins<InventoryProduct>(links, Object.fromEntries(catalogs.ok.map(({ branch, value }) => [branch, matchProducts(value, texto)])), everything);
        const searched = await perBranch(catalogs.ok.map((c) => c.branch), async (b) => {
          const found = matched[b]!;
          if (!found.length || found.length > MAX_SALES_CODES) return { found, rows: [] };
          return { found, rows: await adnQuery(b, salesRangeSql(found.length), [...found.map((p) => p.code), desde, hasta]) };
        });
        const { ok } = searched;
        const failed = [...catalogs.failed, ...searched.failed];
        const broad = ok.find((r) => r.value.found.length > MAX_SALES_CODES);
        if (broad) return { error: `'${texto}' coincide con ${broad.value.found.length} productos: pide un nombre más específico.` };
        const items = new Map<string, SalesItem>();
        const months = new Map<string, number>();
        const units: Partial<Record<BusinessBranch, number>> = {};
        for (const { branch, value } of ok) {
          const names = new Map(value.found.map((p) => [p.code, p.name]));
          units[branch] = 0;
          for (const r of value.rows) {
            const code = String(r.code);
            const n = Number(r.units);
            const name = names.get(code) ?? code;
            // One row for a linked product: La Fría's code stands for both stores.
            const twin = branch === "colon" ? linkedTo(links, "colon", code, "la-fria") : code;
            const key = twin && linkedTo(links, "la-fria", twin, "colon") ? `link:${twin}` : `${code}|${normalize(name)}`;
            const item = items.get(key) ?? { code, name, units: {}, total: 0 };
            item.units[branch] = (item.units[branch] ?? 0) + n;
            item.total += n;
            items.set(key, item);
            units[branch]! += n;
            months.set(String(r.month), (months.get(String(r.month)) ?? 0) + n);
          }
        }
        const sorted = [...items.values()].sort((a, b) => b.total - a.total);
        const byMonth = [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, u]) => ({ month, units: u }));
        const shownSales = sorted.slice(0, 150);
        await Promise.all(
          BUSINESS_BRANCHES.map(async (b) => {
            const mine = shownSales.filter((p) => BUSINESS_BRANCHES.find((x) => p.units[x] !== undefined) === b);
            const info = await familiesOf(b, mine.map((p) => p.code)).catch(() => new Map<string, { family: string; group: string }>());
            for (const p of mine) Object.assign(p, info.get(p.code));
          }),
        );
        if (sorted.length) cards.push({ type: "ventas", title: texto, from: desde, to: hasta, units, items: shownSales, months: byMonth });
        return {
          productos_que_coinciden: Math.max(0, ...ok.map((r) => r.value.found.length)),
          unidades_por_sucursal: Object.fromEntries(ok.map(({ branch }) => [branchName(branch), units[branch]])),
          por_mes: byMonth,
          mas_vendidos: sorted.slice(0, MODEL_ROWS),
          ...note(failed),
        };
      },
    }),

    stock_bajo: tool({
      description: "Productos por debajo de su mínimo (sin sucursal, de las dos tiendas), primero los agotados y los que más venden. Se puede limitar a un grupo o departamento (p. ej. 'papeleria').",
      inputSchema: z.object({ sucursal, grupo: z.string().max(60).optional() }),
      execute: async ({ sucursal: asked, grupo }) => {
        const { ok, failed } = await perBranch(both(asked), async (branch) => {
        const { products, rows, sales } = await stockPicture(branch);
        const keep = grupo ? inNamed(branch, products, grupo) : () => true;
        const items = rows
          .filter((r) => keep(r.product))
          .map((r) => ({
            code: r.product.code,
            name: r.product.name,
            stock: r.product.stock,
            min: r.min,
            weekly: weeklyPace(sales[r.product.code]?.u ?? 0, 6, sales[r.product.code]?.o ?? 0),
            value: r.product.price,
          }))
          .sort((a, b) => Number(a.stock > 0) - Number(b.stock > 0) || b.weekly * b.value - a.weekly * a.value)
          .map(({ value: _value, ...item }) => item);
        const title = grupo ? `Stock bajo · ${grupo}` : "Stock bajo";
        const shown = items.slice(0, 150);
        const info = await familiesOf(branch, shown.map((p) => p.code)).catch(() => new Map<string, { family: string; group: string }>());
        for (const p of shown) Object.assign(p, info.get(p.code));
        if (items.length) cards.push({ type: "faltantes", title, branch, total: items.length, items: shown });
        return {
          sucursal: branchName(branch),
          total: items.length,
          agotados: items.filter((i) => i.stock <= 0).length,
          los_mas_urgentes: items.slice(0, MODEL_ROWS).map((i) => ({ ...i, weekly: Math.round(i.weekly * 10) / 10 })),
        };
        });
        return { tiendas: ok.map((r) => r.value), ...note(failed) };
      },
    }),

    que_pedir: tool({
      description: "Sugerencia de qué conviene pedir (sin sucursal, en las dos tiendas) y cuántas piezas, descontando lo que ya viene en camino o está en borradores. Se puede limitar a un grupo o departamento.",
      inputSchema: z.object({
        sucursal,
        grupo: z.string().max(60).optional(),
        texto: z.string().min(2).max(60).optional().describe("Producto o tipo de producto que ella quiere pedir, p. ej. 'lentes' o 'foami carta'. Úsalo siempre que diga 'quiero pedir X'."),
        sin_tarjeta: z.boolean().optional().describe("true si solo necesitas los códigos para armar un pedido de un grupo que ya se mostró: no repite la tarjeta."),
      }),
      execute: async ({ sucursal: asked, grupo, texto, sin_tarjeta }) => {
        const { ok, failed } = await perBranch(both(asked), async (branch) => {
        const { rows, options, group, pending } = await restockSetup(branch, grupo, texto);
        const { groups, otherGroups } = suggestGroups(rows, { ...options, groupOf: (r) => group(r.product) });
        const shaped = groups.map((g) => ({
          name: g.key,
          total: g.items.length + g.rest.length,
          items: g.items.map((i) => ({ code: i.product.code, name: i.product.name, stock: i.product.stock, need: i.need })),
        }));
        return { branch, shaped, otherGroups, pending };
        });
        // One group once, with what each store needs: she orders by group, not by store.
        const merged = new Map<string, { name: string; parts: { branch: BusinessBranch; total: number; items: (typeof ok)[number]["value"]["shaped"][number]["items"] }[] }>();
        for (const { value } of ok) {
          for (const g of value.shaped) {
            const key = normalize(g.name);
            const m = merged.get(key) ?? { name: g.name, parts: [] };
            m.parts.push({ branch: value.branch, total: g.total, items: g.items });
            merged.set(key, m);
          }
        }
        const need = (g: { parts: { items: { need: number }[] }[] }) => g.parts.reduce((s, p) => s + p.items.reduce((t, i) => t + i.need, 0), 0);
        const sorted = [...merged.values()].sort((a, b) => need(b) - need(a));
        // One row per product with both stores side by side: a product linked across stores is one row, and the other
        // store's stock is shown even when it has nothing to order there.
        const links = await cachedLinks();
        const byCode = Object.fromEntries(await Promise.all(BUSINESS_BRANCHES.map(async (b) => [b, new Map((await catalog(b).catch(() => [])).map((p) => [p.code, p]))] as const)));
        const families = new Map<string, string>();
        await Promise.all(
          BUSINESS_BRANCHES.map(async (b) => {
            const codes = sorted.flatMap((g) => g.parts.filter((p) => p.branch === b).flatMap((p) => p.items.map((i) => i.code)));
            for (const [code, v] of await familiesOf(b, codes).catch(() => new Map<string, { family: string; group: string }>())) families.set(`${b}:${code}`, v.family);
          }),
        );
        const groups: Extract<Card, { type: "pedir" }>["groups"] = sorted.map((g) => {
          const rows = new Map<string, { name: string; stores: { branch: BusinessBranch; code: string; stock: number; need: number }[] }>();
          for (const p of g.parts) {
            for (const i of p.items) {
              const twin = p.branch === "la-fria" ? undefined : linkedTo(links, p.branch, i.code, "la-fria");
              const key = twin && twin !== i.code ? twin : `${p.branch}:${i.code}`;
              const row = rows.get(p.branch === "la-fria" ? i.code : key) ?? rows.get(key) ?? { name: i.name, stores: [] };
              row.stores.push({ branch: p.branch, code: i.code, stock: i.stock, need: i.need });
              rows.set(p.branch === "la-fria" ? i.code : key, row);
            }
          }
          for (const row of rows.values()) {
            for (const other of BUSINESS_BRANCHES) {
              if (row.stores.some((s) => s.branch === other)) continue;
              const mine = row.stores[0];
              const code = linkedTo(links, mine.branch, mine.code, other);
              const found = code ? byCode[other].get(code) : undefined;
              if (found) row.stores.push({ branch: other, code: found.code, stock: found.stock, need: 0 });
            }
            row.stores.sort((a, b) => BUSINESS_BRANCHES.indexOf(a.branch) - BUSINESS_BRANCHES.indexOf(b.branch));
          }
          const items = [...rows.values()].sort((a, b) => b.stores.reduce((s, x) => s + x.need, 0) - a.stores.reduce((s, x) => s + x.need, 0)).map((r) => ({ ...r, family: families.get(`${r.stores[0].branch}:${r.stores[0].code}`) }));
          return { name: g.name, totals: g.parts.map((p) => ({ branch: p.branch, total: p.total })), items };
        });
        if (groups.length && !sin_tarjeta && !arming) cards.push({ type: "pedir", groups });
        return {
          grupos: groups.map((g) => ({
            grupo: g.name,
            por_pedir_en_cada_tienda: Object.fromEntries(g.totals.map((p) => [branchName(p.branch), p.total])),
            primeros: g.items.slice(0, 5).map((i) => ({
              producto: i.name,
              tiendas: i.stores.map((s) => ({ sucursal: branchName(s.branch), codigo: s.code, nombre_en_esa_tienda: byCode[s.branch].get(s.code)?.name, quedan: s.stock <= 0 ? "agotado" : s.stock, pedir: s.need })),
            })),
          })),
          ...(ok.some((r) => r.value.otherGroups) ? { hay_otros_grupos_menos_urgentes: true } : {}),
          ...(ok.some((r) => r.value.pending === null) ? { aviso: "No se pudo revisar lo que ya está pedido: podría repetirse algo." } : {}),
          ...note(failed),
        };
      },
    }),

    pedidos: tool({
      description: "Pedidos a proveedores. 'abiertos' = borradores, enviados (en camino) y recibidos sin rectificar. 'recientes' incluye los ya rectificados.",
      inputSchema: z.object({ cuales: z.enum(["abiertos", "borradores", "recientes"]) }),
      execute: async ({ cuales }) => {
        const orders = (await readOrders())
          .filter((o) => (cuales === "borradores" ? o.status === "DRAFT" : cuales === "abiertos" ? o.status !== "RECTIFIED" && o.status !== "LOADED" : true))
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
          .slice(0, 20)
          .map((o) => ({
            id: o.id,
            ref: String(o.ref ?? ""),
            supplier: String(o.supplier ?? ""),
            status: o.status,
            lines: Number(o.line_count ?? 0),
            date: caracasDay(new Date(String(o.received_at ?? o.sent_at ?? o.updated_at))),
            differences: Number(o.diff_count ?? 0),
          }));
        if (orders.length) cards.push({ type: "pedidos", title: `Pedidos ${cuales}`, orders });
        return orders.map(({ id: _id, status, ...o }) => ({ ...o, estado: ORDER_STATUS_MAP[status].title }));
      },
    }),
  };
}
