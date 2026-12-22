// Etapa 1 de las facturas de compra: lee las fotos/PDF y saca las líneas, SIN tocar ADN ni Firestore. Uso:
//   npx tsx --env-file=.env.local scripts/invoice-extract.ts [provider:model] [--dir=<carpeta>] [--only=<texto en el nombre>]
// Carpeta por defecto: ~/Documents/inversiones-kb/dev/facturas-compra (la-fria/, colon/ y, sueltas, las que traen las dos tiendas).
// Resultados: <carpeta>/_resultados/<tienda>__<archivo>.json y resumen.md. Cada factura se comprueba sola: cantidad x precio = total de la
// línea y suma de líneas = total de la factura. Lo que no cuadra queda marcado para revisar.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DIR = arg("dir") ?? join(process.env.HOME!, "Documents/inversiones-kb/dev/facturas-compra");
const ONLY = arg("only")?.toLowerCase();
const SPEC = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "anthropic:claude-sonnet-5-5";
const OUT = join(DIR, "_resultados");
const TMP = join(tmpdir(), "invoice-extract");
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

const PROMPT = `Esta es la foto (o PDF) de una factura o nota de entrega de COMPRA de mercancía de una papelería/variedades en Venezuela. Puede ser impresa, escrita a mano o digital. La moneda es dólares (USD) salvo que diga otra cosa.
Extrae lo que se lee, sin inventar nada. Si algo no se lee con seguridad, pon null y marca la línea como dudosa.
Una imagen puede traer las facturas de DOS tiendas ("La Fría" y "Colón"): devuelve una factura por tienda. Si dice una sola tienda o ninguna, devuelve una sola.
Responde SOLO un JSON con esta forma:
{"facturas":[{"tienda":"la-fria"|"colon"|null,"proveedor":"nombre del que vende","numero":"número de la factura o nota o null","fecha":"AAAA-MM-DD o null","moneda":"USD","lineas":[{"cantidad":5,"unidad":"docena|paquete|caja|bulto|pieza|null","descripcion":"texto tal como se lee","precio_unitario":20,"total_linea":100,"dudoso":false,"nota":"por qué es dudoso, o vacío"}],"total_factura":418,"comentarios":"cualquier cosa rara: tachones, páginas cortadas, descuentos, flete"}]}
Reglas: copia la descripción como está escrita (no la corrijas ni la traduzcas); "unidad" es la unidad en que se cobra el precio (docena, paquete...), no las piezas sueltas; si hay descuentos, flete o IVA, ponlos en "comentarios" y no como líneas; los números con coma o punto decimal van como número.`;

type Linea = { cantidad: number | null; unidad: string | null; descripcion: string; precio_unitario: number | null; total_linea: number | null; dudoso?: boolean; nota?: string };
type Factura = { tienda: string | null; proveedor: string | null; numero: string | null; fecha: string | null; moneda: string | null; lineas: Linea[]; total_factura: number | null; comentarios?: string };

const files: { path: string; folder: string }[] = [];
for (const e of readdirSync(DIR)) {
  const p = join(DIR, e);
  if (statSync(p).isDirectory()) {
    if (e.startsWith("_")) continue;
    for (const f of readdirSync(p)) if (/\.(jpe?g|png|heic|pdf)$/i.test(f)) files.push({ path: join(p, f), folder: e });
  } else if (/\.(jpe?g|png|heic|pdf)$/i.test(e)) files.push({ path: p, folder: "ambas" });
}
const todo = files.filter((f) => !ONLY || f.path.toLowerCase().includes(ONLY));

function input(path: string) {
  if (/\.pdf$/i.test(path)) return { type: "file" as const, data: readFileSync(path), mediaType: "application/pdf" };
  const out = join(TMP, Buffer.from(path).toString("hex").slice(-40) + ".jpg");
  execFileSync("sips", ["-Z", "2000", "-s", "format", "jpeg", path, "--out", out], { stdio: "ignore" });
  return { type: "image" as const, image: readFileSync(out) };
}
function model(spec: string) {
  const i = spec.indexOf(":");
  return spec.slice(0, i) === "openai" ? openai(spec.slice(i + 1)) : anthropic(spec.slice(i + 1));
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** What does not add up in one invoice. */
function check(f: Factura) {
  const issues: string[] = [];
  let sum = 0;
  let missing = false;
  f.lineas.forEach((l, i) => {
    if (l.total_linea == null) missing = true;
    else sum += l.total_linea;
    if (l.cantidad != null && l.precio_unitario != null && l.total_linea != null && Math.abs(l.cantidad * l.precio_unitario - l.total_linea) > 0.01)
      issues.push(`línea ${i + 1} (${l.descripcion}): ${l.cantidad} x ${l.precio_unitario} = ${r2(l.cantidad * l.precio_unitario)}, dice ${l.total_linea}`);
    if (l.dudoso) issues.push(`línea ${i + 1} (${l.descripcion}) dudosa: ${l.nota ?? ""}`);
  });
  if (missing) issues.push("hay líneas sin total");
  if (f.total_factura == null) issues.push("no se leyó el total de la factura");
  else if (Math.abs(sum - f.total_factura) > 0.01) issues.push(`suma de líneas ${r2(sum)} ≠ total de la factura ${f.total_factura}`);
  return { sum: r2(sum), ok: issues.length === 0, issues };
}

(async () => {
  const summary: string[] = [`# Lectura de facturas · ${SPEC} · ${new Date().toISOString().slice(0, 16)}`, ""];
  let okCount = 0, total = 0;
  for (const f of todo) {
    const name = f.path.split("/").pop()!;
    const t0 = Date.now();
    try {
      const r = await generateText({ model: model(SPEC), messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, input(f.path)] }] });
      const json = JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]) as { facturas: Factura[] };
      writeFileSync(join(OUT, `${f.folder}__${name}.json`), JSON.stringify({ archivo: f.path, modelo: SPEC, ...json }, null, 1));
      for (const fa of json.facturas) {
        const c = check(fa);
        total++;
        if (c.ok) okCount++;
        const line = `${c.ok ? "OK " : "REVISAR"} [${f.folder}] ${name} → ${fa.tienda ?? "?"} · ${fa.proveedor ?? "?"} #${fa.numero ?? "?"}: ${fa.lineas.length} líneas, suma ${c.sum}, total ${fa.total_factura ?? "?"} (${((Date.now() - t0) / 1000).toFixed(0)}s)`;
        console.log(line);
        summary.push(`- ${line}`, ...c.issues.map((x) => `    - ${x}`));
      }
    } catch (e) {
      const line = `ERROR [${f.folder}] ${name}: ${(e as Error).message.slice(0, 150)}`;
      console.log(line);
      summary.push(`- ${line}`);
    }
  }
  summary.push("", `Facturas que cuadran solas: ${okCount}/${total}`);
  writeFileSync(join(OUT, "resumen.md"), summary.join("\n"));
  console.log(`\n-> cuadran solas ${okCount}/${total}. Detalle en ${OUT}/resumen.md`);
})();
