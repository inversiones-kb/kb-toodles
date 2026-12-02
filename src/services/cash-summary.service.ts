import { adnQuery, type AdnRow } from "@/lib/adn";
import {
  RESUMEN_T1_ORDER,
  RESUMEN_T1_SQL,
  RESUMEN_T2_ORDER,
  RESUMEN_T2_SQL,
} from "@/lib/adn-queries";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { IngestMoney } from "@/services/ingest.service";

// Row names from ADN's "RESUMEN GENERAL DE CAJA" overview (see
// agent/master-machine/reports_examples/checkout_report_example.pdf).
const PUNTO_DE_VENTA = "PUNTO DE VENTA";
const BANESCO = "BANESCO";
const BANCO_EFECTIVO_PESOS = "BANCO EFECTIVO PESOS";
const EFECTIVO_BOLIVARES = "EFECTIVO BOLIVARES";

export interface CashSummary {
  money: IngestMoney;
  // 0 means ADN had nothing for this window (wrong caja, date or window), so
  // posting would overwrite good system values with zeros.
  rowCount: number;
}

function bind(order: string, v: Record<string, string>): string[] {
  return [...order].map((t) => v[t]);
}

// Runs ResumenT1 + ResumenT2 for one shift window and reduces them to the
// fields the app persists. Same reduction master-machine's buildSummary did.
export async function buildCashSummary(
  branch: BusinessBranch,
  date: string,
  caja: string,
  start: string,
  end: string,
): Promise<CashSummary> {
  const v = { D: date, C: caja, S: start, E: end };
  const [t1, t2] = await Promise.all([
    adnQuery(branch, RESUMEN_T1_SQL, bind(RESUMEN_T1_ORDER, v)),
    adnQuery(branch, RESUMEN_T2_SQL, bind(RESUMEN_T2_ORDER, v)),
  ]);

  const money: IngestMoney = {
    cop: { system: 0 },
    bs: { pos_system: 0, mobile_system: 0, cash_system: 0, cash_cop_rate: 0 },
  };
  const rows: AdnRow[] = [...t1, ...t2];
  for (const r of rows) {
    const monto = Number(r.MONTO);
    switch (r.NOMBRE) {
      case PUNTO_DE_VENTA:
        money.bs.pos_system = monto;
        break;
      case BANESCO:
        money.bs.mobile_system = monto;
        break;
      case BANCO_EFECTIVO_PESOS:
        money.cop.system = monto;
        // ADN prints MONTOOTRAMONEDA = monto / tasaCOP: that gives COP per Bs.
        if (monto > 0) {
          money.bs.cash_cop_rate = Math.round((Number(r.MONTOOTRAMONEDA) / monto) * 1e4) / 1e4;
        }
        break;
      case EFECTIVO_BOLIVARES:
        money.bs.cash_system = monto;
        break;
    }
  }
  return { money, rowCount: rows.length };
}
