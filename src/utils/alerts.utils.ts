import { computeBankDiffs, computeRegisterBalanceDiff, RECONCILIATION_GRACE_COP } from "@/utils/reconciliation.utils";
import { caracasDay } from "@/utils/checkout.utils";
import { numberFormatter } from "@/utils/formatters";
import type { RegisterBalance } from "@/validations/registerBalance.validations";

// docs/plan-alertas.md phases 1 and 2: rules over one branch/day, computed by the
// nightly pull. The result is a ready-to-send Telegram (HTML) message, so
// thresholds and wording change with an app deploy, never in n8n.
export const BIG_DIFF_COP = 20_000;
export const OFFSET_NET_COP = 10_000;
// Sales outside every shift: ignore a few minutes around open/close and stray docs.
export const SHIFT_GRACE_MIN = 10;
export const MIN_UNCOVERED_SALES = 5;
export const REPEAT_SHORTAGES = 3;

export interface AdnSale {
  caja: number;
  usuario: string;
  hora: string; // HH:MM:SS, store local time
}

export interface DayExtras {
  // Every ADN sale of the day; undefined if that query failed.
  sales?: AdnSale[];
  // Shifts of the last 7 days (report date included), for repeated shortages.
  history?: RegisterBalance[];
  // Shifts still OPEN that were opened before the report date.
  forgotten?: RegisterBalance[];
  // Shifts of earlier days that this run reconciled.
  recovered?: RegisterBalance[];
}

export interface DayShift {
  balance: RegisterBalance;
  // The pull asked ADN for this shift's window and got no rows.
  noAdnData: boolean;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cop = (n: number) => numberFormatter.format(Math.abs(Math.round(n)));

const shortName = (b: RegisterBalance) =>
  // First name + first surname only: Telegram lines stay short.
  [b.user_snapshot?.name, b.user_snapshot?.last_name]
    .map((part) => part?.trim().split(/\s+/)[0])
    .filter(Boolean)
    .join(" ") || "sin nombre";

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Firestore Timestamp or Date -> minutes since midnight in Caracas.
function localMinutes(value: unknown): number | null {
  const date =
    value instanceof Date ? value : (value as { toDate?: () => Date } | null | undefined)?.toDate?.();
  if (!date) return null;
  return minutes(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Caracas",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  );
}

// Sales no shift covers: either someone sold without opening a shift, or a shift
// was opened after (or closed before) the sales. Either way the cash count of
// that register cannot be trusted until the shifts are fixed.
function uncoveredSales(shifts: RegisterBalance[], sales: AdnSale[]): string[] {
  const out: string[] = [];
  const cajas = [...new Set(sales.map((s) => s.caja))].sort((a, b) => a - b);
  for (const caja of cajas) {
    const own = shifts
      .filter((b) => b.checkout_number === caja)
      .map((b) => ({
        b,
        from: localMinutes(b.open_at),
        to: localMinutes(b.closed_at) ?? 24 * 60,
      }))
      .filter((w): w is { b: RegisterBalance; from: number; to: number } => w.from !== null);
    const sold = sales.filter((s) => s.caja === caja);
    const inside = (s: AdnSale, w: { from: number; to: number }) =>
      minutes(s.hora) >= w.from - SHIFT_GRACE_MIN && minutes(s.hora) <= w.to + SHIFT_GRACE_MIN;
    const loose = sold.filter((s) => !own.some((w) => inside(s, w)));
    if (loose.length < MIN_UNCOVERED_SALES) continue;

    const times = loose.map((s) => s.hora.slice(0, 5)).sort();
    const range = `${times[0]} a ${times[times.length - 1]}`;
    const empty = own.find((w) => !sold.some((s) => inside(s, w)));
    if (empty) {
      out.push(
        `Caja ${caja} · ${esc(shortName(empty.b))}: turno sin ventas, pero la caja vendió de ${range} (abrió tarde o en otra caja)`,
      );
    } else {
      const users = [...new Set(loose.map((s) => s.usuario))].join(", ");
      out.push(
        `Caja ${caja}: ${loose.length} ventas sin turno, ${range} (usuario ADN ${esc(users)})`,
      );
    }
  }
  return out;
}

// dd-mm in store time.
const localDay = (value: unknown) => {
  const date =
    value instanceof Date ? value : (value as { toDate?: () => Date } | null | undefined)?.toDate?.();
  return date ? caracasDay(date).split("-").reverse().slice(0, 2).join("-") : "?";
};

const hhmm = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "America/Caracas", hour: "2-digit", minute: "2-digit" }).format(d);

const forgottenShifts = (shifts: RegisterBalance[]) =>
  shifts
    .filter((b) => b.status === "OPEN" && !b.is_deleted)
    .sort((a, b) => a.checkout_number - b.checkout_number)
    .map((b) => `Caja ${b.checkout_number} · ${esc(shortName(b))}: turno abierto desde ${localDay(b.open_at)}`);

function repeatedShortages(history: RegisterBalance[]): string[] {
  const byUser = new Map<string, { name: string; diffs: number[] }>();
  for (const b of history) {
    if (b.status !== "CHECKED" || b.is_adjustment || b.is_deleted) continue;
    const { diff } = computeRegisterBalanceDiff(b);
    if (diff >= -BIG_DIFF_COP) continue;
    const entry = byUser.get(b.user_id) ?? { name: shortName(b), diffs: [] };
    entry.diffs.push(diff);
    byUser.set(b.user_id, entry);
  }
  return [...byUser.values()]
    .filter((e) => e.diffs.length >= REPEAT_SHORTAGES)
    .map(
      (e) =>
        `${esc(e.name)}: ${e.diffs.length} faltantes en 7 días, suman ${cop(e.diffs.reduce((a, b) => a + b, 0))}`,
    );
}

// Clean-shift rate of the last 7 days against the week before the new close screen
// (3-10 Dec 2026, measured on the shifts as the cashiers left them).
export const CLEAN_SINCE = "2026-12-11";
const CLEAN_BEFORE: Record<string, number> = { "la-fria": 44, colon: 71 };

function cleanRate(history: RegisterBalance[]): string[] {
  const measured = history.filter((b) => {
    if (!b.first_check || b.is_deleted || b.is_adjustment) return false;
    const opened =
      b.open_at instanceof Date ? b.open_at : (b.open_at as unknown as { toDate: () => Date }).toDate();
    return caracasDay(opened) >= CLEAN_SINCE;
  });
  if (!measured.length) return [];
  const clean = measured.filter((b) => b.first_check!.clean).length;
  const rate = Math.round((clean / measured.length) * 100);
  const before = CLEAN_BEFORE[measured[0].branch];
  const trend = before === undefined ? "" : ` · antes ${before}% ${rate > before ? "▲" : rate < before ? "▼" : "="}`;
  return [`📊 Turnos limpios, 7 días: ${rate}% (${clean} de ${measured.length})${trend}`];
}

export function buildDayReport(
  branchTitle: string,
  date: string,
  shifts: DayShift[],
  { sales, history = [], forgotten = [], recovered = [] }: DayExtras = {},
): string {
  const live = shifts
    .filter((s) => !s.balance.is_adjustment && !s.balance.is_deleted)
    .sort((a, b) => a.balance.checkout_number - b.balance.checkout_number);
  const [, month, day] = date.split("-");
  const title = `<b>Cuadre ${day}-${month} · ${branchTitle}</b>`;
  // A day closed as adjustment period raises nothing.
  const adjusted = !live.length && shifts.some((s) => s.balance.is_adjustment);
  const loose =
    adjusted || !sales ? [] : uncoveredSales(live.map((s) => s.balance), sales);
  const old = forgottenShifts(forgotten);
  if (!live.length && !loose.length && !old.length && !recovered.length && (sales || adjusted))
    return `${title}\nSin turnos registrados.`;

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
    const who = `Caja ${b.checkout_number} · ${esc(shortName(b))}`;
    const diff = diffs.get(s);

    // The cashier's own answer when opening on a register that had already sold (see cajero page).
    if (b.opening_sales?.mine === false) {
      const from = b.opening_sales.from ? new Date(b.opening_sales.from) : null;
      review.push(`${who}: dijo que las ventas anteriores de la caja${from ? ` (desde ${hhmm(from)})` : ""} no eran suyas`);
    }
    if (b.opening_sales?.unchecked) review.push(`${who}: abrió sin poder revisar las ventas anteriores de la caja`);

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

  // Punto is the register's whole day, registered by its last shift (computeBankDiffs only returns it there,
  // and not while another shift of that day is still open or waiting for ADN). Earlier shifts are partial.
  const allShifts = live.map((s) => s.balance);
  for (const s of live) {
    const b = s.balance;
    if (b.status !== "CHECKED") continue;
    const punto = computeBankDiffs(b, allShifts).find((x) => x.label === "Punto");
    if (!punto) continue;
    const team = allShifts.filter((o) => o.checkout_number === b.checkout_number);
    const involved = team.length > 1 ? ` (caja del día completo; turnos: ${team.map((o) => esc(shortName(o))).join(", ")})` : "";
    urgent.push(
      `Caja ${b.checkout_number} · ${esc(shortName(b))}: el punto ${punto.diff < 0 ? "falta" : "sobra"} Bs ${numberFormatter.format(Math.abs(punto.diff))} frente a ADN${involved}`,
    );
  }

  for (const b of recovered) {
    const { diff } = computeRegisterBalanceDiff(b);
    const result =
      Math.abs(diff) <= RECONCILIATION_GRACE_COP ? "cuadra" : `${diff < 0 ? "faltan" : "sobran"} ${cop(diff)}`;
    const text = `Recuperado ${localDay(b.open_at)} · Caja ${b.checkout_number} · ${esc(shortName(b))}: ${result}`;
    (diff < -BIG_DIFF_COP ? urgent : review).push(text);
  }
  urgent.push(...loose, ...repeatedShortages(history));
  review.push(...old);
  if (sales === undefined) review.push("No se pudo revisar ventas fuera de turno");

  const balanced = values.filter((v) => Math.abs(v) <= RECONCILIATION_GRACE_COP).length;
  const sign = Math.round(net) > 0 ? "+" : Math.round(net) < 0 ? "-" : "";
  return [
    title,
    `${live.length} turno(s) · ${balanced} cuadran · neto ${sign}${cop(net)} COP`,
    ...urgent.map((t) => `🔴 ${t}`),
    ...review.map((t) => `🟡 ${t}`),
    ...(minor ? [`⚪ ${minor} diferencia(s) menor(es)`] : []),
    ...(!urgent.length && !review.length && !minor ? ["✅ Todo en orden"] : []),
    ...cleanRate(history),
  ].join("\n");
}
