// Price change for ONE product in ADN, mirroring what ADN's own screen writes (checked in
// AUDITOR.ADN_HISTOPRECIOS): PRE_PRECIOCOP = COP price, PRE_PRECIO = COP x TASAVTACOP,
// PRE_PRECIOUSD = PRE_PRECIO / TASAVTA. Pilot tool: one product per run.
//   npx tsx --env-file=.env.local scripts/adn-prices.ts show <branch> <code>
//   npx tsx --env-file=.env.local scripts/adn-prices.ts set <branch> <code> <new COP price> (--preview | --yes)
// `set` needs the write window open first (scripts/adn-names.ts arm <branch> <minutes>).
import { writeFileSync } from "node:fs";
import { adnQuery, adnWrite } from "../src/lib/adn";
import type { BusinessBranch } from "../src/types/businessBranch.types";

const [cmd, branch, code, price] = process.argv.slice(2) as [string, BusinessBranch, string, string];
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const WHERE = "PRE_UGR_PDT_CODIGO = ? AND PRE_UGR_UND_ID = 'UND' AND PRE_PLT_LISTA = 'A'";

async function row() {
  const r = await adnQuery(
    branch,
    `SELECT CAST(PRE_PRECIO AS DOUBLE) p, CAST(PRE_PRECIOCOP AS DOUBLE) cop, CAST(PRE_PRECIOUSD AS DOUBLE) usd, CAST(PRE_PORUTIL AS DOUBLE) util, PRE_SINCROUPD s FROM adn_precios WHERE ${WHERE}`,
    [code],
  );
  if (r.length !== 1) throw new Error(`expected exactly 1 price row for ${code}, found ${r.length}`);
  const name = await adnQuery(branch, "SELECT PDT_DESCRIPCION n FROM adn_productos WHERE PDT_CODIGO = ?", [code]);
  return { ...r[0], name: name[0]?.n } as { p: number; cop: number; usd: number; util: number; s: number; name: string };
}

// Factors come from ADN's own rate table (latest day that has them), not from constants here.
async function factors() {
  const t = await adnQuery(branch, "SELECT TASAVTACOP f, TASAVTA u FROM tasa WHERE TASAVTACOP > 0 AND TASAVTA > 0 ORDER BY DIA DESC LIMIT 1");
  return { f: Number(t[0].f), u: Number(t[0].u) };
}

(async () => {
  const cur = await row();
  const { f, u } = await factors();
  console.log("ahora:", cur, "| factores:", { TASAVTACOP: f, TASAVTA: u });
  if (cmd === "show") return;
  const cop = Number(price);
  if (!(cop > 0) || cop % 100 !== 0) throw new Error("price must be a positive COP amount in hundreds");
  // Refuse rows that don't already follow the formula (e.g. Colón 030172): something else is wrong there.
  if (Math.abs(cur.p - round2(cur.cop * f)) > 0.01) throw new Error("this row doesn't follow PRE_PRECIO = COP x factor; fix it by hand first");
  const next = { cop, p: round2(cop * f), usd: round2(round2(cop * f) / u) };
  console.log("nuevo:", next);
  const mode = process.argv.includes("--yes") ? "apply" : process.argv.includes("--preview") ? "preview" : null;
  if (!mode) throw new Error("add --preview or --yes");
  // Only if the row is still exactly as we just read it.
  const res = await adnWrite(
    branch,
    `UPDATE adn_precios SET PRE_PRECIOCOP = ?, PRE_PRECIO = ?, PRE_PRECIOUSD = ? WHERE ${WHERE} AND PRE_PRECIOCOP = ? AND PRE_PRECIO = ? AND PRE_PRECIOUSD = ?`,
    [next.cop, next.p, next.usd, code, cur.cop, cur.p, cur.usd],
    { mode, maxRows: 1 },
  );
  console.log(mode, "-> filas afectadas:", res.affected);
  if (mode === "apply") {
    const file = `/Users/sandrobeltran/Documents/inversiones-kb/adn-names/precio-${branch}-${code}.revert.json`;
    writeFileSync(file, JSON.stringify({ branch, code, name: cur.name, antes: { cop: cur.cop, p: cur.p, usd: cur.usd }, despues: next }, null, 1));
    console.log("respaldo:", file, "| ahora:", await row());
  }
})();
