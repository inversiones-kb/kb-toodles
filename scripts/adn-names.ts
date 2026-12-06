// Product-name clean-up for ADN, in two separate steps so nothing changes by accident.
//   plan : npx tsx --env-file=.env.local scripts/adn-names.ts plan <la-fria|colon> <tiers, e.g. A or A,B> [out.json]
//          Read-only. Writes the list of changes (old and new name = also your backup).
//   d-csv : ... d-csv <out.csv>          one row per price-code (tier D) change, for Excel: fill "decision".
//   d-plan: ... d-plan <file.csv> <outDir> turns the rows marked APROBADO into <outDir>/<branch>-D.json plans.
//   arm  : ... arm <branch> <minutes>   opens the agent's write window (0 closes it). Needed first.
//   apply: ... apply <plan.json> --preview [--limit N]   runs and rolls back: shows what would change
//          ... apply <plan.json> --yes [--limit N]       really writes. Each row only changes if its
//          name is still the old one. Writes <plan>.revert.json to undo it (apply it as a plan).
import { readFileSync, writeFileSync } from "node:fs";
import { adnArmWrites, adnQuery, adnWrite } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { fixName, priceCode, type NameTier } from "../src/utils/product-names";

const [cmd, a, b, c] = process.argv.slice(2);
type NameChange = { code: string; from: string; to: string };
const UPDATE_NAME =
  "UPDATE adn_productos SET PDT_DESCRIPCION = ? WHERE PDT_CODIGO = ? AND BINARY PDT_DESCRIPCION = BINARY ?";

async function plan(branch: BusinessBranch, tiers: NameTier[], out: string) {
  const rows = await adnQuery(
    branch,
    "SELECT PDT_CODIGO code, PDT_DESCRIPCION name FROM adn_productos WHERE PDT_CODIGO REGEXP '^[0-9]{6}$' AND PDT_ESTADO = '1'",
  );
  // Real COP price per product (tier D); products without one keep their code untouched.
  const prices = new Map<string, number>();
  if (tiers.includes("D")) for (const r of await adnQuery(branch, CATALOG_SQL)) prices.set(String(r.code), Number(r.price));
  const changes: NameChange[] = [];
  let tooLong = 0;
  for (const r of rows) {
    const to = fixName(String(r.name), tiers, prices.get(String(r.code)));
    if (to === r.name) continue;
    if (to.length > 80) tooLong++; // PDT_DESCRIPCION is varchar(80)
    else changes.push({ code: String(r.code), from: String(r.name), to });
  }
  // A unique index on the name would make some UPDATEs fail: look before proposing.
  const uniq = await adnQuery(
    branch,
    "SELECT INDEX_NAME i FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'adn_productos' AND COLUMN_NAME = 'PDT_DESCRIPCION' AND NON_UNIQUE = 0",
  );
  // Two products ending up with the same name is allowed by ADN today, but worth knowing.
  const seen = new Map<string, number>();
  for (const r of rows) {
    const n = changes.find((x) => x.code === r.code)?.to ?? String(r.name);
    seen.set(n, (seen.get(n) ?? 0) + 1);
  }
  const clash = changes.filter((x) => (seen.get(x.to) ?? 0) > 1).length;
  writeFileSync(out, JSON.stringify({ branch, tiers, at: new Date().toISOString(), changes }, null, 1));
  console.log({ branch, tiers, products: rows.length, changes: changes.length, skipped_over_80_chars: tooLong, unique_index_on_name: uniq.length > 0, names_that_would_repeat: clash, file: out });
  changes.slice(0, 12).forEach((x) => console.log(`  ${x.code} ${JSON.stringify(x.from)} -> ${JSON.stringify(x.to)}`));
}

async function apply(file: string, mode: "preview" | "apply", limit: number) {
  const { branch, changes } = JSON.parse(readFileSync(file, "utf8")) as { branch: BusinessBranch; changes: NameChange[] };
  const todo = changes.slice(0, limit);
  const done: NameChange[] = [];
  let skipped = 0;
  for (const [i, x] of todo.entries()) {
    // One row per call, only if the name is still the old one (affected 0 = edited meanwhile).
    const res = await adnWrite(branch, UPDATE_NAME, [x.to, x.code, x.from], { mode, maxRows: 1 });
    if (res.affected === 1) done.push(x);
    else skipped++;
    if ((i + 1) % 50 === 0) console.log(`${i + 1}/${todo.length}`);
    if (mode === "apply") {
      writeFileSync(file.replace(/\.json$/, "") + ".revert.json", JSON.stringify({ branch, changes: done.map((d) => ({ code: d.code, from: d.to, to: d.from })) }, null, 1));
    }
  }
  console.log({ branch, mode, would_or_did_change: done.length, skipped_because_name_changed_meanwhile: skipped });
}

const BRANCHES: BusinessBranch[] = ["la-fria", "colon"];
const TAIL_P = / P\d+(?:\.\d+)?$/;
const COLS = ["decision", "sucursal", "codigo", "nombre_actual", "precio_cop", "P_actual", "P_propuesto", "cambio", "tipo", "familia", "nombre_nuevo"];

// Spanish-locale Excel opens ";" separated files properly; "," would land in a single column.
const cell = (v: string | number) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

async function dCsv(out: string) {
  const lines = [COLS.join(";")];
  for (const b of BRANCHES) {
    const names = await adnQuery(b, "SELECT PDT_CODIGO code, PDT_DESCRIPCION name FROM adn_productos WHERE PDT_CODIGO REGEXP '^[0-9]{6}$' AND PDT_ESTADO = '1'");
    const prices = new Map((await adnQuery(b, CATALOG_SQL)).map((r) => [String(r.code), Number(r.price)]));
    for (const r of names) {
      const name = String(r.name), price = prices.get(String(r.code));
      const to = fixName(name, ["D"], price);
      if (to === name || !price) continue;
      const have = Number(name.match(/ P(\d+(?:\.\d+)?)$/)![1]), next = Number(priceCode(price).slice(1));
      const rel = next / have;
      const small = (rel >= 1 && rel <= 1.15) || (Math.floor(next) === Math.floor(have) && next < 1000 && have < 1000);
      const pct = Math.round((rel - 1) * 100);
      lines.push([
        small ? "APROBADO" : "", b, String(r.code), name, price, "P" + have, priceCode(price), (pct >= 0 ? "+" : "") + pct + "%",
        small ? "pequeño" : "GRANDE", name.replace(TAIL_P, "").split(" ").slice(0, 2).join(" "), to,
      ].map(cell).join(";"));
    }
  }
  writeFileSync(out, "\ufeff" + lines.join("\n"));
  console.log({ file: out, rows: lines.length - 1, aprobados_por_defecto: lines.filter((l) => l.startsWith("APROBADO")).length });
}

// Minimal CSV reader (quotes, ; or , separator, BOM) so Excel can save it either way.
function parseCsv(text: string): string[][] {
  const t = text.replace(/^\ufeff/, "");
  const sep = t.split("\n", 1)[0].includes(";") ? ";" : ",";
  const rows: string[][] = [[""]];
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i], row = rows[rows.length - 1];
    if (q) { if (c === '"' && t[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (c === '"') q = false; else row[row.length - 1] += c; }
    else if (c === '"') q = true;
    else if (c === sep) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

function dPlan(file: string, dir: string) {
  const [head, ...rows] = parseCsv(readFileSync(file, "utf8"));
  const ix = Object.fromEntries(COLS.map((c) => [c, head.map((h) => h.trim()).indexOf(c)]));
  if (Object.values(ix).some((i) => i < 0)) throw new Error("CSV columns changed: expected " + COLS.join(";"));
  const plans: Record<string, NameChange[]> = { "la-fria": [], colon: [] };
  const count = { aprobados: 0, rechazados: 0, sin_decidir: 0, ignorados_por_seguridad: 0 };
  for (const r of rows) {
    const d = r[ix.decision].trim().toUpperCase();
    if (d === "RECHAZADO" || d === "NO") count.rechazados++;
    else if (d !== "APROBADO" && d !== "SI") count.sin_decidir++;
    else {
      const branch = r[ix.sucursal].trim(), from = r[ix.nombre_actual], to = r[ix.nombre_nuevo];
      const code = r[ix.codigo].trim().padStart(6, "0"); // Excel drops leading zeros
      // Only the final price code may differ, and it must be well formed: guards against a mangled cell.
      if (!plans[branch] || !TAIL_P.test(from) || !TAIL_P.test(to) || from.replace(TAIL_P, "") !== to.replace(TAIL_P, "")) { count.ignorados_por_seguridad++; continue; }
      plans[branch].push({ code, from, to });
      count.aprobados++;
    }
  }
  for (const b of BRANCHES) {
    writeFileSync(`${dir}/${b}-D.json`, JSON.stringify({ branch: b, tiers: ["D"], at: new Date().toISOString(), changes: plans[b] }, null, 1));
    console.log(b, plans[b].length, "cambios ->", `${dir}/${b}-D.json`);
  }
  console.log(count);
}

(async () => {
  if (cmd === "plan") return plan(a as BusinessBranch, b.split(",") as NameTier[], c ?? `${a}-names-${b.replace(/,/g, "")}.json`);
  if (cmd === "d-csv") return dCsv(a);
  if (cmd === "d-plan") return dPlan(a, b);
  if (cmd === "arm") console.log(await adnArmWrites(a as BusinessBranch, Number(b ?? 15)));
  else if (cmd === "apply") {
    const lim = process.argv.indexOf("--limit");
    const limit = lim > 0 ? Number(process.argv[lim + 1]) : Infinity;
    if (process.argv.includes("--preview")) return apply(a, "preview", limit);
    if (!process.argv.includes("--yes")) throw new Error("Refusing to write without --yes (or use --preview)");
    return apply(a, "apply", limit);
  } else console.log("usage: plan <branch> <tiers> [out.json] | arm <branch> <minutes, 0 closes> | apply <plan.json> (--preview | --yes) [--limit N]");
})();
