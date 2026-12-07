// Read-only preview of the minimum-stock rules against a branch's live ADN data:
// who matches each group, overlaps between groups, and how long the "below minimum" list is
// once inactive products (no reception note and no sale in the last N months) are left out.
//   npx tsx --env-file=.env.local scripts/stock-preview.ts <branch> [months=6]
import { STOCK_RULES } from "../src/data/stockRules";
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { matchingRules, tokens } from "../src/utils/stock-minimums";

const branch = process.argv[2] as BusinessBranch;
const months = Number(process.argv[3] ?? 6);

(async () => {
  const rules = STOCK_RULES[branch];
  if (!rules) throw new Error(`no rules for ${branch}`);
  const products = (await adnQuery(branch, CATALOG_SQL)).map((r) => ({ code: String(r.code), name: String(r.name), price: Number(r.price), stock: Number(r.stock) }));

  // Active = a reception note (NRC) in the window; sales are only counted for comparison.
  const received = new Set(
    (await adnQuery(branch, `SELECT DISTINCT m.MPR_UPP_PDT_CODIGO c FROM ADN_MOVPRO m
      INNER JOIN ADN_DOCPRO d ON d.DPV_NUMERO = m.MPR_DPV_NUMERO AND d.DPV_TDT_CODIGO = m.MPR_DPV_TDT_CODIGO AND d.DPV_SCS_CODIGO = m.MPR_DPV_SCS_CODIGO AND d.DPV_PVD_CODIGO = m.MPR_DPV_PVD_CODIGO
      WHERE m.MPR_ACTIVO = 1 AND m.MPR_CONTABLE > 0 AND d.DPV_ACTIVO = 1 AND d.DPV_TIPTRA = 'D' AND d.DPV_FECHA >= DATE_SUB(CURDATE(), INTERVAL ? MONTH)`, [months])).map((r) => String(r.c)),
  );
  const sold = new Set(
    (await adnQuery(branch, "SELECT DISTINCT MCL_UPP_PDT_CODIGO c FROM ADN_MOVCLI WHERE MCL_ACTIVO = 1 AND MCL_FECHAHORA >= DATE_SUB(NOW(), INTERVAL ? MONTH)", [months])).map((r) => String(r.c)),
  );
  console.log({ productos: products.length, recibidos_en_ventana: received.size, vendidos_en_ventana: sold.size });

  const per = new Map<string, { n: number; below: number; active: number; belowActive: number; samples: string[] }>();
  const conflicts = new Map<string, number>();
  const unmatched: Record<string, Map<string, number>> = { "01": new Map(), "09": new Map() };
  let withMin = 0, below = 0, belowActive = 0, belowActiveNoSale = 0;
  for (const p of products) {
    const m = matchingRules(p, rules);
    if (!m.length) {
      const dep = p.code.slice(0, 2);
      if (unmatched[dep]) for (const w of new Set(tokens(p.name))) unmatched[dep].set(w, (unmatched[dep].get(w) ?? 0) + 1);
      continue;
    }
    const best = m[0];
    const key = `${best.rule.department} ${best.rule.label}${best.rule.words ? "" : " (departamento)"}`;
    const s = per.get(key) ?? { n: 0, below: 0, active: 0, belowActive: 0, samples: [] };
    const isActive = received.has(p.code); // owner decision: a reception note in the window
    const isBelow = p.stock < best.rule.min;
    s.n++;
    if (isActive) s.active++;
    if (isBelow) s.below++;
    if (isBelow && isActive) s.belowActive++;
    if (s.samples.length < 3 && best.rule.words) s.samples.push(p.name);
    per.set(key, s);
    withMin++;
    if (isBelow) below++;
    if (isBelow && isActive) belowActive++;
    if (isBelow && !isActive && sold.has(p.code)) belowActiveNoSale++;
    if (m.length > 1 && m[0].rule.words && m[1].rule.words) {
      const k = m.map((x) => x.rule.label).join(" + ");
      conflicts.set(k, (conflicts.get(k) ?? 0) + 1);
    }
  }
  console.table(
    [...per.entries()].sort().map(([k, s]) => ({ regla: k, productos: s.n, activos: s.active, bajo_minimo: s.below, bajo_y_activos: s.belowActive, ejemplos: s.samples.join(" | ").slice(0, 90) })),
  );
  console.log({ productos_con_minimo: withMin, bajo_minimo: below, bajo_minimo_y_activos: belowActive, bajo_minimo_vendidos_pero_no_recibidos: belowActiveNoSale });
  console.log("productos que cumplen dos grupos a la vez:", Object.fromEntries(conflicts));
  for (const [dep, words] of Object.entries(unmatched)) {
    console.log(`palabras mas comunes en ${dep} SIN grupo:`, [...words.entries()].filter(([w]) => w.length > 2 && !/^P\d/.test(w) && !/^\d/.test(w)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w, n]) => `${w}(${n})`).join(" "));
  }
})();
