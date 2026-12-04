import { computeRegisterBalanceDiff, RECONCILIATION_GRACE_COP } from "@/utils/reconciliation.utils";
import { numberFormatter } from "@/utils/formatters";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

// Phase 1 of docs/plan-alertas.md: rules over one branch/day, computed by the
// nightly pull. The result is a ready-to-send Telegram (HTML) message, so
// thresholds and wording change with an app deploy, never in n8n.
export const BIG_DIFF_COP = 20_000;
export const OFFSET_NET_COP = 10_000;

export interface DayShift {
  balance: RegisterBalance;
  // The pull asked ADN for this shift's window and got no rows.
  noAdnData: boolean;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cop = (n: number) => numberFormatter.format(Math.abs(Math.round(n)));

export function buildDayReport(branchTitle: string, date: string, shifts: DayShift[]): string {
  const live = shifts
    .filter((s) => !s.balance.is_adjustment && !s.balance.is_deleted)
    .sort((a, b) => a.balance.checkout_number - b.balance.checkout_number);
  const [, month, day] = date.split("-");
  const title = `<b>Cuadre ${day}-${month} · ${branchTitle}</b>`;
  if (!live.length) return `${title}\nSin turnos registrados.`;

  const diffs = new Map(
    live
      .filter((s) => s.balance.status === "CHECKED")
      .map((s) => [s, computeRegisterBalanceDiff(s.balance).diff]),
  );
  const values = [...diffs.values()];
  const net = values.reduce((a, b) => a + b, 0);
  // Registers offset each other: someone is over, someone short, and the day nets out.
  const offsets =
    Math.abs(net) <= OFFSET_NET_COP && values.some((v) => v > 0) && values.some((v) => v < 0);

  const urgent: string[] = [];
  const review: string[] = [];
  let minor = 0;
  for (const s of live) {
    const b = s.balance;
    // First name + first surname only: Telegram lines stay short.
    const name = [b.user_snapshot?.name, b.user_snapshot?.last_name]
      .map((part) => part?.trim().split(/\s+/)[0])
      .filter(Boolean)
      .join(" ");
    const who = `Caja ${b.checkout_number} · ${esc(name || "sin nombre")}`;
    const diff = diffs.get(s);

    if (b.status === "OPEN") {
      review.push(`${who}: sin cerrar`);
      continue;
    }
    if (diff === undefined) {
      const counted = b.money ? computeRegisterBalanceDiff(b).totalCop : 0;
      if (s.noAdnData && counted > 0) urgent.push(`${who}: contó ${cop(counted)} y ADN no tiene datos`);
      else review.push(`${who}: pendiente sin cuadrar`);
      continue;
    }
    const size = Math.abs(diff);
    if (size > BIG_DIFF_COP) {
      const text = `${who}: ${diff < 0 ? "faltan" : "sobran"} ${cop(diff)}`;
      if (offsets) review.push(`${text} (se compensa entre cajas)`);
      else if (diff < 0) urgent.push(text);
      else review.push(text);
    } else if (size > RECONCILIATION_GRACE_COP) {
      minor += 1;
    }
    const cashBs = b.money?.bs?.cash_system ?? 0;
    if (cashBs > 0) review.push(`${who}: ${cop(cashBs)} Bs en efectivo`);
  }

  const balanced = values.filter((v) => Math.abs(v) <= RECONCILIATION_GRACE_COP).length;
  const sign = Math.round(net) > 0 ? "+" : Math.round(net) < 0 ? "-" : "";
  return [
    title,
    `${live.length} turno(s) · ${balanced} cuadran · neto ${sign}${cop(net)} COP`,
    ...urgent.map((t) => `🔴 ${t}`),
    ...review.map((t) => `🟡 ${t}`),
    ...(minor ? [`⚪ ${minor} diferencia(s) menor(es)`] : []),
    ...(!urgent.length && !review.length && !minor ? ["✅ Todo en orden"] : []),
  ].join("\n");
}
