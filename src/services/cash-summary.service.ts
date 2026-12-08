import { adnQuery, type AdnRow } from "@/lib/adn";
import {
  RESUMEN_T1_ORDER,
  RESUMEN_T1_SQL,
  RESUMEN_T2_ORDER,
  RESUMEN_T2_SQL,
} from "@/lib/adn-queries";
import type { BusinessBranch } from "@/types/businessBranch.types";
import type { IngestMoney } from "@/services/ingest.service";
import { sumCashRows } from "@/utils/cash-methods";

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

  const rows: AdnRow[] = [...t1, ...t2];
  const total = sumCashRows(rows);
  const money: IngestMoney = {
    cop: { system: total.pesos },
    bs: {
      pos_system: total.punto,
      mobile_system: total.pago_movil,
      cash_system: total.efectivo_bs,
      // ADN prints MONTOOTRAMONEDA = monto / tasaCOP: that gives COP per Bs.
      cash_cop_rate: total.pesos > 0 ? Math.round((total.pesos_en_otra_moneda / total.pesos) * 1e4) / 1e4 : 0,
    },
  };
  return { money, rowCount: rows.length };
}
