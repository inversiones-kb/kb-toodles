import { tool } from "ai";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { RESUMEN_T1_ORDER, RESUMEN_T1_SQL, RESUMEN_T2_ORDER, RESUMEN_T2_SQL } from "@/lib/adn-queries";
import { readShifts } from "@/lib/today";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { Card, ExpenseRow, MoneyRow } from "@/utils/assistant";
import { type CashByMethod, type Currency, emptyCash, METHODS_OF, sumCashRows, sumDollars } from "@/utils/cash-methods";
import { caracasDay } from "@/utils/checkout.utils";
import { rankMismatches } from "@/utils/mismatches";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

// Money questions: what came in (ADN), who mismatches (our shifts) and what was spent (our expenses).
// Read-only, like the rest of the assistant's tools.

const branchName = (b: BusinessBranch) => BUSINESS_BRANCH_MAP[b].title;
const sucursal = z.enum(BUSINESS_BRANCHES).optional().describe("Sucursal. Omitir para las dos.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = (date: Date) => date.toLocaleTimeString("en-GB", { timeZone: "America/Caracas", hour12: false });

/** ADN's overview for a window; caja "" means every register. */
async function cashIn(branch: BusinessBranch, from: string, to: string, caja: string, start: string, end: string): Promise<CashByMethod> {
  const values: Record<string, string> = { C: caja, S: start, E: end };
  // In both queries the dates come as (from, to) pairs.
  const bind = (order: string) => {
    let dates = 0;
    return [...order].map((token) => (token === "D" ? (dates++ % 2 === 0 ? from : to) : values[token]));
  };
  const [a, b] = await Promise.all([adnQuery(branch, RESUMEN_T1_SQL, bind(RESUMEN_T1_ORDER)), adnQuery(branch, RESUMEN_T2_SQL, bind(RESUMEN_T2_ORDER))]);
  return sumCashRows([...a, ...b]);
}

/** The registers open right now in a branch, with the moment each one opened. */
async function openShifts(branch: BusinessBranch, today: string) {
  const snap = await adminDb!
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("created_at", ">=", new Date(`${today}T00:00:00-04:00`))
    .where("created_at", "<=", new Date(`${today}T23:59:59.999-04:00`))
    .where("is_deleted", "==", false)
    .get();
  return snap.docs
    .map((d) => d.data() as RegisterBalance & { open_at?: { toDate: () => Date } })
    .filter((s) => s.status !== "CHECKED" && !s.closed_at && s.open_at)
    .sort((a, b) => a.checkout_number - b.checkout_number);
}

const MODEL_NAMES = {
  pesos: "efectivo_en_pesos_incluye_lo_cobrado_en_dolares",
  punto: "punto_de_venta_bs",
  pago_movil: "pago_movil_bs",
  efectivo_bs: "efectivo_bolivares_bs",
  dolares: "cuenta_dolares_del_sistema_usd",
  otros: "otros",
} as const;

/** What the model reads of one row: only the asked currency, and no empty lines besides the main ones. */
function forModel({ money, dollars }: MoneyRow, only?: Currency) {
  const keys = only ? METHODS_OF[only] : (Object.keys(MODEL_NAMES) as (keyof typeof MODEL_NAMES)[]);
  const always: string[] = ["pesos", "punto", "pago_movil"];
  return {
    ...Object.fromEntries(keys.filter((k) => money[k] || always.includes(k)).map((k) => [MODEL_NAMES[k as keyof typeof MODEL_NAMES], money[k]])),
    ...(dollars ? { dolares_contados_por_cajeros_usd: dollars.usd, equivalen_en_pesos: dollars.cop, por_tasa: dollars.rates } : {}),
  };
}

const isClosed = (s: RegisterBalance) => !!s.closed_at || s.status === "CHECKED";

/** Shifts of a range of days: their counted dollars live in our app, not in ADN. */
async function shiftsBetween(from: string, to: string) {
  const snap = await adminDb!
    .collection("register_balances")
    .where("created_at", ">=", new Date(`${from}T00:00:00-04:00`))
    .where("created_at", "<=", new Date(`${to}T23:59:59.999-04:00`))
    .get();
  return snap.docs.map((d) => d.data() as RegisterBalance).filter((s) => !s.is_deleted);
}

export function moneyTools(cards: Card[]) {
  const both = (b?: BusinessBranch) => (b ? [b] : BUSINESS_BRANCHES);

  return {
    entradas: tool({
      description:
        "Dinero que entró entre dos fechas (pasa las dos si es un rango); sin fechas, hoy. Efectivo en pesos, punto de venta, pago móvil y efectivo en Bs salen del sistema de ventas; los dólares salen de lo que contó cada cajero al cerrar su turno en esta app (el sistema de ventas los anota como pesos, así que el efectivo en pesos ya los incluye). Si preguntan por una sola moneda, pasa moneda. Con turnos_abiertos=true: lo que lleva cada caja abierta ahora desde que abrió (sin dólares, que se cuentan al cerrar).",
      inputSchema: z.object({
        desde: day.optional(),
        hasta: day.optional(),
        moneda: z.enum(["pesos", "bolivares", "dolares"]).optional(),
        turnos_abiertos: z.boolean().optional(),
        sucursal,
      }),
      execute: async ({ desde, hasta, moneda, turnos_abiertos, sucursal: only }) => {
        const today = caracasDay(new Date());
        const from = turnos_abiertos ? today : (desde ?? hasta ?? today);
        const to = turnos_abiertos ? today : (hasta ?? from);
        if (turnos_abiertos && moneda === "dolares") return { nota: "Los dólares de una caja abierta no se saben todavía: se cuentan al cerrar el turno." };
        const counted = !turnos_abiertos && (!moneda || moneda === "dolares") ? await shiftsBetween(from, to) : null;
        const rows: MoneyRow[] = [];
        const failed: string[] = [];
        await Promise.all(
          both(only).map(async (branch) => {
            // Without any closed shift the dollars are unknown, not zero.
            const closed = counted?.filter((s) => s.branch === branch && isClosed(s)) ?? [];
            const dollars = closed.length ? sumDollars(closed.map((s) => s.money?.usd)) : undefined;
            try {
              if (!turnos_abiertos) {
                const money = moneda === "dolares" ? emptyCash() : await cashIn(branch, from, to, "", "00:00:00", "23:59:59");
                rows.push({ branch, label: branchName(branch), money, ...(dollars && (dollars.usd || moneda) ? { dollars } : {}) });
                return;
              }
              for (const shift of await openShifts(branch, today)) {
                const who = [shift.user_snapshot?.name, shift.user_snapshot?.last_name].map((p) => p?.trim().split(" ")[0]).filter(Boolean).join(" ");
                const money = await cashIn(branch, today, today, String(shift.checkout_number).padStart(2, "0"), clock(shift.open_at!.toDate()), "23:59:59");
                rows.push({ branch, label: `Caja ${shift.checkout_number} · ${who}`, money });
              }
            } catch (error) {
              console.error("Assistant money lookup failed", branch, error);
              failed.push(branchName(branch));
            }
          }),
        );
        rows.sort((a, b) => a.branch.localeCompare(b.branch) || a.label.localeCompare(b.label));
        // Registers working today are normal; one left open on an earlier day is not. Never mix them.
        const notClosed = counted?.filter((s) => !isClosed(s) && both(only).includes(s.branch)) ?? [];
        const openToday = notClosed.filter((s) => caracasDay((s.created_at as unknown as { toDate: () => Date }).toDate()) === today).length;
        const leftOpen = notClosed.length - openToday;
        if (rows.length) cards.push({ type: "entradas", from, to, open: !!turnos_abiertos, only: moneda, openToday, leftOpen, rows });
        const withDollars = rows.flatMap((r) => (r.dollars ? [r.dollars] : []));
        return {
          desde: from,
          hasta: to,
          filas: rows.map((r) => ({ sucursal: branchName(r.branch), ...(turnos_abiertos ? { caja: r.label } : {}), ...forModel(r, moneda), ...(moneda === "dolares" && !r.dollars ? { dolares: "todavía no hay cierres: no se sabe cuántos van" } : {}) })),
          ...(withDollars.length > 1
            ? { total_dolares_usd: withDollars.reduce((sum, d) => sum + d.usd, 0), total_dolares_en_pesos: withDollars.reduce((sum, d) => sum + d.cop, 0) }
            : {}),
          ...(openToday ? { cajas_trabajando_hoy: `${openToday} cajas siguen trabajando hoy (es normal); sus dólares se suman cuando cierren` } : {}),
          ...(leftOpen ? { turnos_de_dias_anteriores_que_quedaron_sin_cerrar: leftOpen } : {}),
          ...(turnos_abiertos && !rows.length && !failed.length ? { nota: "No hay cajas abiertas ahora." } : {}),
          ...(failed.length ? { aviso: `No respondió el servidor de ${failed.join(" y ")}` } : {}),
        };
      },
    }),

    descuadres: tool({
      description: "Quién ha descuadrado más entre dos fechas: por cajero, turnos revisados, cuántos descuadrados y cuánto faltó y sobró en efectivo. Sin fechas, el mes en curso.",
      inputSchema: z.object({ desde: day.optional(), hasta: day.optional(), sucursal }),
      execute: async ({ desde, hasta, sucursal: only }) => {
        const today = caracasDay(new Date());
        const to = hasta ?? today;
        const from = desde ?? `${to.slice(0, 8)}01`;
        const shifts = (await readShifts(from, to)).filter((s) => !only || s.branch === only);
        const people = rankMismatches(shifts);
        if (people.length) cards.push({ type: "descuadres", from, to, people });
        return {
          desde: from,
          hasta: to,
          turnos_revisados: shifts.filter((s) => s.status === "CHECKED").length,
          // Ordered: most money short first.
          cajeros: people.slice(0, 8).map((p) => ({ nombre: p.name, turnos: p.shifts, descuadrados: p.off, faltante_total: p.short, sobrante_total: p.over, descuadres_punto_o_pago_movil: p.bank })),
        };
      },
    }),

    gastos: tool({
      description: "Gastos (salidas de dinero) que los cajeros registraron entre dos fechas; sin fechas, hoy.",
      inputSchema: z.object({ desde: day.optional(), hasta: day.optional(), sucursal }),
      execute: async ({ desde, hasta, sucursal: only }) => {
        if (!adminDb) throw new Error("Firestore unavailable");
        const from = desde ?? hasta ?? caracasDay(new Date());
        const to = hasta ?? from;
        const snap = await adminDb
          .collection("expenses")
          .where("created_at", ">=", new Date(`${from}T00:00:00-04:00`))
          .where("created_at", "<=", new Date(`${to}T23:59:59.999-04:00`))
          .get();
        const docs = snap.docs.map((d) => d.data()).filter((e) => !e.is_deleted && both(only).includes(e.branch));
        // Who registered each one: the cashier of its shift.
        const ids = [...new Set(docs.map((e) => e.shift_id as string))];
        const shifts = ids.length ? await adminDb.getAll(...ids.map((id) => adminDb!.collection("register_balances").doc(id))) : [];
        const cashiers = new Map(shifts.map((s) => [s.id, String(s.data()?.user_snapshot?.name ?? "").split(" ")[0]]));
        const rows: ExpenseRow[] = docs
          .map((e) => ({
            branch: e.branch as BusinessBranch,
            day: caracasDay(e.created_at.toDate()),
            description: String(e.description || "Sin descripción").slice(0, 120),
            amount: Number(e.amount),
            currency: String(e.currency ?? "COP"),
            cashier: cashiers.get(e.shift_id) ?? "",
          }))
          .sort((a, b) => b.day.localeCompare(a.day) || b.amount - a.amount);
        const totals: Record<string, number> = {};
        for (const r of rows) totals[`${branchName(r.branch)} ${r.currency}`] = (totals[`${branchName(r.branch)} ${r.currency}`] ?? 0) + r.amount;
        if (rows.length) cards.push({ type: "gastos", from, to, rows: rows.slice(0, 60), total: rows.length });
        return { desde: from, hasta: to, cantidad: rows.length, totales: totals, mayores: [...rows].sort((a, b) => b.amount - a.amount).slice(0, 8) };
      },
    }),
  };
}
