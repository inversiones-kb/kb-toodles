import { tool } from "ai";
import { randomUUID } from "crypto";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { liveDebts, scannedInvoices } from "@/lib/debts";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import type { Card } from "@/utils/assistant";
import { caracasDay } from "@/utils/checkout.utils";
import { accountNamed, byCreditor, CURRENCIES, ledger, money, r2, totalsOf } from "@/utils/debts";
import { supplierKey, uniqueSuppliers } from "@/utils/orders.utils";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency = z.enum(CURRENCIES);

// Accounts payable in the chat. Reading is free; writing is propose-then-confirm: the tool only builds a card and her
// tap on it saves, through the same routes as the screen.
export function debtTools(cards: Card[]) {
  return {
    deudas: tool({
      description: "Lo que la empresa debe (cuentas por pagar, de las dos tiendas juntas). Sin proveedor: cuánto se le debe a cada uno. Con proveedor: además lo anotado y abonado en su cuenta.",
      inputSchema: z.object({ proveedor: z.string().max(100).optional() }),
      execute: async ({ proveedor }) => {
        const debts = await liveDebts();
        const today = caracasDay(new Date());
        const accounts = byCreditor(debts, today);
        const name = proveedor ? accountNamed(accounts.map((a) => a.name), proveedor) : undefined;
        if (proveedor && !name) return { problema: `No hay una cuenta que se llame "${proveedor}".`, cuentas: accounts.map((a) => a.name) };
        const shown = accounts.filter((a) => (name ? a.name === name : a.totals.length));
        const lines = name ? ledger(shown[0].debts).slice(0, 12).map((l) => ({ kind: l.kind, date: l.date, amount: l.amount, currency: l.currency, text: l.text })) : undefined;
        const total = totalsOf(shown.flatMap((a) => a.debts));
        if (shown.length) cards.push({ type: "deudas", title: name ?? "Cuentas por pagar", total, rows: name ? [] : shown.map((a) => ({ name: a.name, totals: a.totals, overdue: a.overdue })), lines });
        return {
          total_que_se_debe: total.map((t) => money(t.amount, t.currency)),
          cuentas: shown.map((a) => ({ proveedor: a.name, debe: a.totals.map((t) => money(t.amount, t.currency)), ...(a.overdue ? { vencida: true } : {}) })),
          ...(lines ? { movimientos: lines.map((l) => ({ fecha: l.date, tipo: l.kind === "payment" ? "abono" : "deuda", monto: money(l.amount, l.currency), nota: l.text })) } : {}),
        };
      },
    }),

    preparar_deuda_pedido: tool({
      description: "Prepara la deuda de un pedido de la app con el total de su factura escaneada ('anota el pedido de Daniel como deuda'). No guarda nada: en la tarjeta ella elige a crédito o de contado. No preguntes el monto: sale de la factura.",
      inputSchema: z.object({
        proveedor: z.string().min(2).max(100),
        factura: z.string().optional().describe("El 'id' de la factura elegida, cuando la herramienta devolvió varias."),
      }),
      execute: async ({ proveedor, factura }) => {
        const orders = (await adminDb!.collection(ORDERS_COLLECTION).select("supplier", "is_deleted", "updated_at").get()).docs.filter((d) => !d.data().is_deleted && d.data().supplier);
        const names = uniqueSuppliers(orders.map((d) => String(d.data().supplier)));
        const name = accountNamed(names, proveedor);
        if (!name) return { problema: `No hay pedidos de "${proveedor}".`, proveedores_con_pedidos: names.slice(0, 40) };
        const theirs = orders
          .filter((d) => supplierKey(String(d.data().supplier)) === supplierKey(name))
          .sort((a, b) => String(b.data().updated_at).localeCompare(String(a.data().updated_at)))
          .slice(0, 8);
        const invoices = (await Promise.all(theirs.map((d) => scannedInvoices(d.id)))).flat().filter((i) => i.amount > 0);
        if (!invoices.length) return { problema: `Los pedidos de ${name} no tienen factura escaneada. Pregúntale el monto y usa preparar_deuda.` };
        const debts = await liveDebts();
        const open = invoices.filter((i) => !debts.some((d) => d.order_id === i.order_id && d.branch === i.branch));
        if (!open.length) return { problema: `Las facturas de los pedidos de ${name} ya están anotadas.` };
        const idOf = (i: (typeof open)[number]) => `${i.order_id}|${i.branch}`;
        const chosen = factura ? open.find((i) => idOf(i) === factura) : open.length === 1 ? open[0] : undefined;
        if (!chosen) {
          return {
            problema: "Hay varias facturas sin anotar. Pregúntale cuál (o cuáles) y vuelve a llamar con su id, una llamada por factura.",
            facturas: open.map((i) => ({ id: idOf(i), tienda: i.branch, fecha: i.date || "sin fecha", numero: i.number || "sin número", total: money(i.amount, i.currency) })),
          };
        }
        const account = byCreditor(debts, caracasDay(new Date())).find((a) => supplierKey(a.name) === supplierKey(name));
        const before = account?.totals.find((t) => t.currency === chosen.currency)?.amount ?? 0;
        cards.push({
          type: "deuda", id: randomUUID(), kind: "debo", creditor: account?.name ?? name, isNew: !account, amount: chosen.amount, currency: chosen.currency, before, after: r2(before + chosen.amount),
          concept: chosen.number ? `Factura ${chosen.number}` : "Pedido", date: chosen.date || caracasDay(new Date()), cash: false,
          order: { id: chosen.order_id, branch: chosen.branch, photo: chosen.photo, warning: [chosen.differs ? `Revisa con el papel: dice ${money(chosen.written, chosen.currency)} y las filas suman ${money(chosen.sum, chosen.currency)}.` : "", chosen.date ? "" : "La factura no tiene fecha: queda con la de hoy."].filter(Boolean).join(" ") },
        });
        return { preparado: `Factura de ${name} por ${money(chosen.amount, chosen.currency)}`, guardado: false, ella_elige: "a crédito o de contado, en la tarjeta" };
      },
    }),

    preparar_deuda: tool({
      description: "Prepara una anotación en cuentas por pagar: 'debo' (nueva deuda: 'le debo 500 a Daniel', 'Daniel me fió 200') o 'abono' (pago: 'le aboné 100 a Daniel'). No guarda nada: ella toca el botón de la tarjeta. Nunca inventes el monto.",
      inputSchema: z.object({
        tipo: z.enum(["debo", "abono"]),
        proveedor: z.string().min(2).max(100),
        monto: z.number().positive().max(1e12),
        moneda: currency.optional().describe("Solo si ella la dijo: USD (dólares), COP (pesos), BS (bolívares)."),
        concepto: z.string().max(200).optional().describe("Para 'debo': de qué es. Para 'abono': una nota."),
        fecha: day.optional().describe("Solo si dijo cuándo."),
        de_contado: z.boolean().optional().describe("Compra ya pagada."),
        nuevo_proveedor: z.boolean().optional().describe("Solo si ella confirmó que es alguien que no está en las cuentas."),
      }),
      execute: async ({ tipo, proveedor, monto, moneda, concepto, fecha, de_contado, nuevo_proveedor }) => {
        const [debts, providers, orders] = await Promise.all([liveDebts(), adminDb!.collection("providers").get(), adminDb!.collection(ORDERS_COLLECTION).select("supplier", "is_deleted").get()]);
        const accounts = byCreditor(debts, caracasDay(new Date()));
        const known = uniqueSuppliers([
          ...accounts.map((a) => a.name),
          // Most of whom she buys from are only written on orders.
          ...[...providers.docs, ...orders.docs].filter((d) => !d.data().is_deleted).map((d) => String(d.data().name ?? d.data().supplier ?? "")),
        ]);
        const found = accountNamed(known, proveedor);
        const account = accounts.find((a) => a.name === found);
        if (tipo === "abono" && !account?.totals.length) {
          return { problema: `No se le debe nada a "${found ?? proveedor}", no hay qué abonar.`, cuentas_con_deuda: accounts.filter((a) => a.totals.length).map((a) => a.name) };
        }
        if (!found && !nuevo_proveedor) return { problema: `"${proveedor}" no está en las cuentas ni en proveedores. Pregúntale si es alguien nuevo o cuál es.`, parecidos: known.slice(0, 30) };

        const owedIn = account?.totals.map((t) => t.currency) ?? [];
        const used = moneda ?? (owedIn.length === 1 ? owedIn[0] : undefined);
        if (!used) return { problema: "Pregúntale en qué moneda: dólares, pesos o bolívares." };
        const before = account?.totals.find((t) => t.currency === used)?.amount ?? 0;
        if (tipo === "abono" && !before) return { problema: `A ${found} no se le debe en esa moneda. Se le debe: ${account!.totals.map((t) => money(t.amount, t.currency)).join(" y ")}. Los abonos van en la moneda de la deuda.` };
        const amount = r2(monto);
        if (tipo === "abono" && amount > before) return { problema: `Es más de lo que se le debe (${money(before, used)}).` };

        const creditor = found ?? proveedor.trim();
        const after = tipo === "abono" ? r2(before - amount) : de_contado ? before : r2(before + amount);
        cards.push({ type: "deuda", id: randomUUID(), kind: tipo, creditor, isNew: !account, amount, currency: used, before, after, concept: concepto?.trim() ?? "", date: fecha ?? caracasDay(new Date()), cash: tipo === "debo" && !!de_contado });
        return { preparado: `${tipo === "abono" ? "Abono" : "Deuda"} de ${money(amount, used)} a ${creditor}`, quedaria_debiendo: money(after, used), guardado: false };
      },
    }),
  };
}
