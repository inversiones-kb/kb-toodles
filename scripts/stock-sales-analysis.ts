// Read-only: how many weeks of sales does each group's minimum actually cover?
//   npx tsx --env-file=.env.local scripts/stock-sales-analysis.ts <branch> [months=6] [group label filter]
// Weekly rate = units sold / weeks in the window (all weeks, so it understates products that were
// out of stock part of the time: those need a higher minimum than shown). Coverage = minimum / weekly rate.
import { STOCK_RULES } from "../src/data/stockRules";
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { matchingRules } from "../src/utils/stock-minimums";

const branch = process.argv[2] as BusinessBranch;
const months = Number(process.argv[3] ?? 6);
const only = process.argv[4]?.toLowerCase();
const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");

(async () => {
  const rules = STOCK_RULES[branch];
  if (!rules) throw new Error(`no rules for ${branch}`);
  const products = (await adnQuery(branch, CATALOG_SQL)).map((r) => ({ code: String(r.code), name: String(r.name), price: Number(r.price), stock: Number(r.stock) }));
  const sold = new Map(
    (await adnQuery(branch, `SELECT MCL_UPP_PDT_CODIGO c, CAST(SUM(MCL_CANTIDAD) AS DOUBLE) u, COUNT(DISTINCT YEARWEEK(MCL_FECHAHORA, 3)) w, COUNT(*) n
      FROM ADN_MOVCLI WHERE MCL_ACTIVO = 1 AND MCL_FECHAHORA >= DATE_SUB(NOW(), INTERVAL ? MONTH) GROUP BY 1`, [months])).map((r) => [String(r.c), { units: Number(r.u), weeks: Number(r.w), lines: Number(r.n) }]),
  );
  const weeks = (months * 30.4) / 7;

  const per = new Map<string, { min: number; rows: { p: (typeof products)[number]; rate: number; cover: number }[] }>();
  for (const p of products) {
    const best = matchingRules(p, rules)[0];
    const s = sold.get(p.code);
    if (!best || !s || s.lines < 3 || s.units <= 0) continue; // only products that really sell
    const key = `${best.rule.department} ${best.rule.label}`;
    if (only && !key.toLowerCase().includes(only)) continue;
    const rate = s.units / weeks;
    const g = per.get(key) ?? { min: best.rule.min, rows: [] };
    g.rows.push({ p, rate, cover: best.rule.min / rate });
    per.set(key, g);
  }

  console.table(
    [...per.entries()].sort().map(([k, g]) => {
      const c = g.rows.map((r) => r.cover);
      return {
        grupo: k,
        minimo: g.min,
        productos_que_venden: g.rows.length,
        ventas_sem_mediana: +median(g.rows.map((r) => r.rate)).toFixed(2),
        cobertura_sem_mediana: +median(c).toFixed(1),
        cubre_menos_1_sem: pct(c.filter((x) => x < 1).length, c.length),
        cubre_mas_8_sem: pct(c.filter((x) => x > 8).length, c.length),
      };
    }),
  );
  if (only) {
    for (const [k, g] of per) {
      console.log(`\n${k} (minimo ${g.min})`);
      console.table(g.rows.sort((a, b) => a.cover - b.cover).slice(0, 12).concat(g.rows.slice(-4)).map((r) => ({ codigo: r.p.code, nombre: r.p.name.slice(0, 44), ventas_sem: +r.rate.toFixed(2), cobertura_sem: +r.cover.toFixed(1), stock: r.p.stock })));
    }
  }
})();
