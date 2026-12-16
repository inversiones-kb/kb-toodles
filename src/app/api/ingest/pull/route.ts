import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { ringClipper } from "@/lib/clipper-bell";
import { DAY_SALES_SQL } from "@/lib/adn-queries";
import { buildCashSummary } from "@/services/cash-summary.service";
import { applyIngest, markNoAdnData, type IngestMoney } from "@/services/ingest.service";
import { getShiftWindows, type ShiftWindow } from "@/services/shift-windows.service";
import { buildDayReport, type AdnSale, type DayShift } from "@/utils/alerts.utils";
import { caracasDay } from "@/utils/checkout.utils";
import type { RegisterBalance } from "@/validations/registerBalance.validations";
import {
  BRANCH_CHECKOUT_COUNT,
  BUSINESS_BRANCH_MAP,
  BUSINESS_BRANCHES,
  type BusinessBranch,
} from "@/types/businessBranch.types";

// Pull-based replacement for master-machine's push: the app asks the branch's
// adn-agent for each PENDING shift's ADN totals (signed SQL, see
// src/lib/adn.ts) and applies them. Called by a scheduler (n8n / Vercel cron).
//   POST { branch, cajas?: ["01","02"], date?: "YYYY-MM-DD", include_checked?: bool, dry_run?: bool }
// dry_run returns what ADN says for every closed shift (PENDING or CHECKED) and
// writes nothing.
// cajas defaults to every register of the branch (one without shifts is a no-op);
// date defaults to yesterday in Caracas (the business day that just closed).
// Pulling yesterday also catches up closed PENDING shifts of the 6 days before
// it, so a shift closed late is still reconciled.
export const maxDuration = 60;

function yesterdayCaracas(): string {
  const ms = Date.now() - 4 * 3600_000 - 24 * 3600_000; // fixed UTC-4, no DST
  return new Date(ms).toISOString().slice(0, 10);
}

interface ShiftOutcome {
  date: string;
  caja: string;
  shift_id: string;
  status: "ingested" | "skipped" | "error" | "dry_run";
  message?: string;
  window?: string;
  rows?: number;
  money?: IngestMoney;
}

const NO_ROWS = "ADN returned no rows";

// ADN sales of the requested registers; undefined (reported as such) if it fails.
async function daySales(
  branch: BusinessBranch,
  date: string,
  cajas: string[],
): Promise<AdnSale[] | undefined> {
  try {
    const wanted = new Set(cajas.map(Number));
    return (await adnQuery(branch, DAY_SALES_SQL, [date]))
      .map((r) => ({ caja: Number(r.caja), usuario: String(r.usuario), hora: String(r.hora) }))
      .filter((s) => wanted.has(s.caja));
  } catch (e) {
    console.error(`Day sales query failed for ${branch} ${date}:`, e);
    return undefined;
  }
}

async function pullShift(
  branch: BusinessBranch,
  date: string,
  caja: string,
  shift: ShiftWindow,
  { includeChecked, dryRun }: { includeChecked: boolean; dryRun: boolean },
): Promise<ShiftOutcome> {
  const base = { date, caja, shift_id: shift.id };
  try {
    const { money, rowCount } = await buildCashSummary(
      branch, date, caja, shift.start_time, shift.end_time,
    );
    if (dryRun) {
      const window = `${shift.start_time}-${shift.end_time}`;
      return { ...base, status: "dry_run", window, rows: rowCount, money };
    }
    // Same guard master-machine had: never overwrite good values with zeros.
    if (rowCount === 0) {
      await markNoAdnData(shift.id);
      return { ...base, status: "skipped", message: NO_ROWS };
    }
    const r = await applyIngest(shift.id, money, includeChecked);
    return r.ok ? { ...base, status: "ingested" } : { ...base, status: "skipped", message: r.message };
  } catch (e) {
    console.error(`Pull ingest failed for ${branch} caja ${caja} shift ${shift.id}:`, e);
    return { ...base, status: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

// Closed shifts still PENDING from the 6 days before `date`. Adjustment-period
// shifts are history already closed as-is: never touched.
// ponytail: shifts without ADN data are retried each night until they age out.
async function lateShifts(branch: BusinessBranch, date: string, cajas: string[]) {
  const snapshot = await adminDb!
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("status", "==", "PENDING")
    .get();
  const from = new Date(`${daysBefore(date, 6)}T00:00:00-04:00`);
  const to = new Date(`${date}T00:00:00-04:00`);
  const wanted = new Set(cajas.map(Number));
  const days = new Set<string>();
  for (const doc of snapshot.docs) {
    const d = doc.data();
    const openAt: Date | undefined = d.open_at?.toDate();
    if (!openAt || openAt < from || openAt >= to) continue;
    if (d.is_deleted || d.is_adjustment || !wanted.has(d.checkout_number)) continue;
    days.add(`${caracasDay(openAt)}|${d.checkout_number}`);
  }
  const ids = new Set(snapshot.docs.filter((x) => !x.data().is_adjustment).map((x) => x.id));
  const out: { date: string; caja: string; shift: ShiftWindow }[] = [];
  for (const key of [...days].sort()) {
    const [day, number] = key.split("|");
    for (const shift of await getShiftWindows(branch, Number(number), day, false)) {
      if (ids.has(shift.id)) out.push({ date: day, caja: number.padStart(2, "0"), shift });
    }
  }
  return out;
}

const daysBefore = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00-04:00`) - n * 86400_000).toISOString().slice(0, 10);

// Shifts nobody closed, opened before the report day (equality filters only).
async function openBefore(branch: BusinessBranch, date: string): Promise<RegisterBalance[]> {
  const snapshot = await adminDb!
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("status", "==", "OPEN")
    .get();
  const start = new Date(`${date}T00:00:00-04:00`);
  return snapshot.docs
    .map((d) => d.data())
    .filter((d) => d.open_at?.toDate() < start) as RegisterBalance[];
}

// Every shift opened between two Caracas days, whatever its status (open ones matter too).
async function dayShifts(
  branch: BusinessBranch,
  from: string,
  date: string,
  cajas: string[],
  noData: Set<string>,
  simulated: Map<string, IngestMoney>,
): Promise<DayShift[]> {
  const snapshots = await Promise.all(
    cajas.map((c) =>
      adminDb!
        .collection("register_balances")
        .where("branch", "==", branch)
        .where("checkout_number", "==", Number(c))
        .where("open_at", ">=", new Date(`${from}T00:00:00-04:00`))
        .where("open_at", "<=", new Date(`${date}T23:59:59.999-04:00`))
        .get(),
    ),
  );
  return snapshots
    .flatMap((s) => s.docs)
    .map((d) => {
      const balance = { ...d.data(), id: d.id } as RegisterBalance;
      const m = simulated.get(d.id);
      if (m) {
        balance.status = "CHECKED";
        balance.money.cop.system = m.cop.system;
        Object.assign(balance.money.bs, m.bs, {
          cash_cop_rate: balance.money.bs.cash_cop_rate || m.bs.cash_cop_rate,
        });
      }
      return { balance, noAdnData: noData.has(d.id) };
    });
}

export async function POST(req: NextRequest) {
  const key = req.headers.get("x-ingest-key");
  if (!key || key !== process.env.INGEST_API_KEY) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    branch?: string;
    cajas?: unknown;
    date?: string;
    include_checked?: boolean;
    dry_run?: boolean;
  } | null;
  const date = body?.date ?? yesterdayCaracas();
  if (
    !body ||
    !(BUSINESS_BRANCHES as readonly string[]).includes(body.branch ?? "") ||
    (body.cajas !== undefined &&
      (!Array.isArray(body.cajas) ||
        !body.cajas.every((c) => typeof c === "string" && /^\d{1,2}$/.test(c)))) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return NextResponse.json(
      { success: false, message: "Need branch; optional cajas (e.g. [\"01\"]) and date YYYY-MM-DD" },
      { status: 400 },
    );
  }
  const branch = body.branch as BusinessBranch;
  const includeChecked = body.include_checked === true;
  const dryRun = body.dry_run === true;
  const cajas =
    (body.cajas as string[] | undefined) ??
    Array.from({ length: BRANCH_CHECKOUT_COUNT[branch] }, (_, i) => String(i + 1));

  const results: ShiftOutcome[] = [];
  // Cajas run one after another: ADN's DB is the live POS database, so no
  // parallel load on it. One failing shift never stops the others.
  for (const rawCaja of cajas) {
    const caja = rawCaja.padStart(2, "0"); // ADN IDCAJA is zero-padded
    let shifts;
    try {
      shifts = await getShiftWindows(branch, Number(caja), date, includeChecked || dryRun);
    } catch (e) {
      results.push({ date, caja, shift_id: "", status: "error", message: String(e) });
      continue;
    }
    for (const shift of shifts) {
      results.push(await pullShift(branch, date, caja, shift, { includeChecked, dryRun }));
    }
  }

  // Nightly run only: asking for an older date stays limited to that date.
  if (date === yesterdayCaracas()) {
    try {
      for (const late of await lateShifts(branch, date, cajas)) {
        results.push(
          await pullShift(branch, late.date, late.caja, late.shift, { includeChecked: false, dryRun }),
        );
      }
    } catch (e) {
      console.error(`Catch-up failed for ${branch} ${date}:`, e);
      results.push({ date, caja: "", shift_id: "", status: "error", message: String(e) });
    }
  }

  // Alerts for the whole day, read after the writes above. A report failure
  // must not turn a successful pull into a failed one.
  let report: string | undefined;
  try {
    const noData = new Set(
      results
        .filter((r) => r.message === NO_ROWS || (r.status === "dry_run" && r.rows === 0))
        .map((r) => r.shift_id),
    );
    // A dry run reports what the day would look like once ingested.
    const simulated = new Map(
      results.filter((r) => r.status === "dry_run" && r.rows).map((r) => [r.shift_id, r.money!]),
    );
    const recovered = new Set(
      results
        .filter((r) => r.date !== date && (r.status === "ingested" || (r.status === "dry_run" && r.rows)))
        .map((r) => r.shift_id),
    );
    const [today, history, sales, forgotten] = await Promise.all([
      dayShifts(branch, date, date, cajas, noData, simulated),
      dayShifts(branch, daysBefore(date, 6), date, cajas, noData, simulated),
      daySales(branch, date, cajas),
      openBefore(branch, date),
    ]);
    report = buildDayReport(BUSINESS_BRANCH_MAP[branch].title, date, today, {
      sales,
      history: history.map((s) => s.balance),
      forgotten,
      recovered: history.map((s) => s.balance).filter((b) => recovered.has(b.id)),
    });
  } catch (e) {
    console.error(`Alert report failed for ${branch} ${date}:`, e);
  }

  // Shifts just judged may have cash mismatches that need their video: ring the store's clipper (best effort, never throws).
  if (!dryRun && results.some((r) => r.status === "ingested")) await ringClipper(branch);

  const failed = results.some((r) => r.status === "error");
  return NextResponse.json(
    { success: !failed, branch, date, results, report },
    { status: failed ? 502 : 200 },
  );
}
