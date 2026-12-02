import { NextRequest, NextResponse } from "next/server";
import { buildCashSummary } from "@/services/cash-summary.service";
import { applyIngest } from "@/services/ingest.service";
import { getShiftWindows } from "@/services/shift-windows.service";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";

// Pull-based replacement for master-machine's push: the app asks the branch's
// stock-server for each PENDING shift's ADN totals (signed SQL, see
// src/lib/adn.ts) and applies them. Called by a scheduler (n8n / Vercel cron).
//   POST { branch, cajas: ["01","02"], date?: "YYYY-MM-DD", include_checked?: bool }
// date defaults to yesterday in Caracas (the business day that just closed).
export const maxDuration = 60;

function yesterdayCaracas(): string {
  const ms = Date.now() - 4 * 3600_000 - 24 * 3600_000; // fixed UTC-4, no DST
  return new Date(ms).toISOString().slice(0, 10);
}

interface ShiftOutcome {
  caja: string;
  shift_id: string;
  status: "ingested" | "skipped" | "error";
  message?: string;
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
  } | null;
  const date = body?.date ?? yesterdayCaracas();
  if (
    !body ||
    !(BUSINESS_BRANCHES as readonly string[]).includes(body.branch ?? "") ||
    !Array.isArray(body.cajas) ||
    body.cajas.length === 0 ||
    !body.cajas.every((c) => typeof c === "string" && /^\d{1,2}$/.test(c)) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return NextResponse.json(
      { success: false, message: "Need branch, cajas (e.g. [\"01\"]) and optional date YYYY-MM-DD" },
      { status: 400 },
    );
  }
  const branch = body.branch as BusinessBranch;
  const includeChecked = body.include_checked === true;

  const results: ShiftOutcome[] = [];
  // Cajas run one after another: ADN's DB is the live POS database, so no
  // parallel load on it. One failing shift never stops the others.
  for (const rawCaja of body.cajas as string[]) {
    const caja = rawCaja.padStart(2, "0"); // ADN IDCAJA is zero-padded
    let shifts;
    try {
      shifts = await getShiftWindows(branch, Number(caja), date, includeChecked);
    } catch (e) {
      results.push({ caja, shift_id: "", status: "error", message: String(e) });
      continue;
    }
    for (const shift of shifts) {
      try {
        const { money, rowCount } = await buildCashSummary(
          branch, date, caja, shift.start_time, shift.end_time,
        );
        if (rowCount === 0) {
          // Same guard master-machine had: never overwrite good values with zeros.
          results.push({ caja, shift_id: shift.id, status: "skipped", message: "ADN returned no rows" });
          continue;
        }
        const r = await applyIngest(shift.id, money, includeChecked);
        results.push(
          r.ok
            ? { caja, shift_id: shift.id, status: "ingested" }
            : { caja, shift_id: shift.id, status: "skipped", message: r.message },
        );
      } catch (e) {
        console.error(`Pull ingest failed for ${branch} caja ${caja} shift ${shift.id}:`, e);
        results.push({
          caja,
          shift_id: shift.id,
          status: "error",
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  const failed = results.some((r) => r.status === "error");
  return NextResponse.json({ success: !failed, branch, date, results }, { status: failed ? 502 : 200 });
}
