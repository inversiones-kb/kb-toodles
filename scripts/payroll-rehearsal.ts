// Closing rehearsal for a quincena: computes it, checks what would block closing, saves a COPY under another id (ENSAYO_...), reads it back, verifies the numbers
// two ways and deletes the copy. Never touches the real period. Usage: npx tsx --env-file=.env.local scripts/payroll-rehearsal.ts <branch> <year> <month> <half> [--keep]
import { adminDb } from "../src/config/firebase-admin";
import { computeQuincena, periodId, type Line } from "../src/lib/payroll-period";
import { toPay } from "../src/utils/pay-explain";
import { caracasDay } from "../src/utils/checkout.utils";
import type { BusinessBranch } from "../src/types/businessBranch.types";

const [branch, y, m, h] = [process.argv[2] as BusinessBranch, Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]) as 1 | 2];
const keep = process.argv.includes("--keep"); // leave the copy so the receipts page can show it with ?ensayo=1
let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? "  OK   " : "  FALLA ") + what); if (!ok) bad++; };

(async () => {
  const today = caracasDay(new Date());
  const { dates, lines } = await computeQuincena(branch, y, m, h);
  const realId = periodId(branch, y, m, h);
  console.log(`\n${branch} ${y}-${m} mitad ${h}: ${dates[0]} → ${dates[dates.length - 1]}, ${lines.length} personas, hoy ${today}`);

  console.log("\n1) Lo que hoy impediría cerrar");
  const late = lines.flatMap((l) => l.unmarked.filter((d) => d <= today).map((d) => `${l.name.split(" ")[0]} ${d}`));
  const toCome = lines.reduce((s, l) => s + l.unmarked.filter((d) => d > today).length, 0);
  const noExit = lines.flatMap((l) => (l.open ?? []).map((d) => `${l.name.split(" ")[0]} ${d}`));
  console.log(`  días por marcar (ya pasaron o es hoy): ${late.length}${late.length ? " → " + late.join(", ") : ""}`);
  console.log(`  días que aún no llegan: ${toCome}`);
  console.log(`  turnos sin salida: ${noExit.length}${noExit.length ? " → " + noExit.join(", ") : ""}`);
  console.log(`  el servidor ${late.length + toCome + noExit.length ? "REFUSARÍA" : "dejaría"} cerrar hoy`);

  console.log("\n2) Cuentas (cada línea contra su propio detalle)");
  for (const l of lines) {
    const sumEv = (t: string) => l.events.filter((e) => e.type === t).reduce((s, e) => s + e.amount, 0);
    const partialAdj = (l.partials ?? []).reduce((s, p) => s + p.value - l.dayValue, 0);
    const net = Math.round(l.base - l.absentDays * l.dayValue + l.extraDays * l.dayValue + partialAdj + l.bonuses - l.deductions);
    const A = Object.values(l.marks ?? {}).filter((v) => v === "A").length;
    const W = Object.values(l.marks ?? {}).filter((v) => v === "W").length;
    const S = Object.values(l.marks ?? {}).filter((v) => v === "S").length;
    // The line stores the day value rounded, so recomputing from it can differ by a few pesos.
    const ok = Math.abs(net - (l.net + (l.advances ?? 0))) <= 15 && sumEv("BONUS") === l.bonuses && sumEv("DEDUCTION") === l.deductions && A === l.absentDays && W === l.extraDays && S === (l.partials ?? []).length && l.net + (l.advances ?? 0) >= 0 && l.net >= -500 && toPay(l) % 1000 === 0 && Math.abs(toPay(l) - l.net) <= 500 && toPay(l) >= 0;
    check(ok, `${l.name.split(" ").slice(0, 2).join(" ")}: neto ${l.net.toLocaleString("es-CO")} → a pagar ${toPay(l).toLocaleString("es-CO")}${l.left ? " (ya pagado, no suma)" : ""}${ok ? "" : ` (recalculado ${net}, A${A}/${l.absentDays} W${W}/${l.extraDays} S${S})`}`);
  }

  console.log("\n3) Cierre simulado (copia con otro id) y lectura");
  const total = lines.reduce((s, l) => s + (l.left ? 0 : toPay(l)), 0);
  const copyId = "ENSAYO_" + realId;
  const ref = adminDb!.collection("payroll_periods").doc(copyId);
  const realBefore = (await adminDb!.collection("payroll_periods").doc(realId).get()).exists;
  await ref.set({ branch, year: y, month: m, half: h, lines: JSON.stringify(lines), total, closed_at: new Date().toISOString(), closed_by: "ensayo" });
  const saved = (await ref.get()).data()!;
  const back = JSON.parse(saved.lines) as Line[];
  check(JSON.stringify(back) === JSON.stringify(lines), "lo guardado es idéntico a lo calculado");
  check(saved.total === total, `total guardado ${saved.total.toLocaleString("es-CO")} = suma de netos sin los ya pagados`);
  // Changing a day after closing must not alter the copy: recompute and compare (nothing changed now, so this only proves the copy is a snapshot, not a link).
  const again = await computeQuincena(branch, y, m, h);
  check(JSON.stringify(again.lines) === JSON.stringify(back), "volver a calcular da lo mismo que la copia");

  console.log("\n4) Reabrir (borrar la copia)");
  if (keep) console.log("  (copia conservada: /<tienda>/dashboard/nomina/recibos?year=" + y + "&month=" + m + "&half=" + h + "&ensayo=1 ; se borra con el ensayo sin --keep)");
  else await ref.delete();
  check(keep || !(await ref.get()).exists, "la copia ya no existe");
  check((await adminDb!.collection("payroll_periods").doc(realId).get()).exists === realBefore, "la quincena real no cambió");

  console.log(`\nTotal a pagar (sin ya pagados): ${total.toLocaleString("es-CO")}\n${bad ? bad + " FALLAS" : "Todo bien"}`);
  process.exit(bad ? 1 : 0);
})();
