// Prueba de conteo de billetes por foto. Uso:
//   npx tsx --env-file=.env.local scripts/bill-count-eval.ts [provider:model ...] [--dir=<carpeta>]
// Verdad: carpeta = denominación, prefijo del archivo = cantidad. En `mixtas` solo se compara el total.
import { tmpdir } from "node:os";
import { readdirSync, readFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { generateText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";

const dirArg = process.argv.find((a) => a.startsWith("--dir="));
const DIR = dirArg?.slice(6) ?? join(process.env.HOME!, "Documents/inversiones-kb/dev/bill-photos");
const TMP = join(tmpdir(), "bill-count-eval");
mkdirSync(TMP, { recursive: true });
const models = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!models.length) models.push("anthropic:claude-haiku-5-5", "anthropic:claude-sonnet-5-5", "anthropic:claude-opus-5-5");

const PROMPT = `Foto de billetes colombianos (COP) sobre una mesa. Denominaciones posibles: 2000, 5000, 10000, 20000, 50000, 100000.
Lista CADA billete visible, uno por uno, de izquierda a derecha y de arriba a abajo, sin saltarte ninguno. Cada billete cuenta una sola vez aunque se vea su anverso o reverso.
Responde SOLO un JSON: {"billetes":[{"denominacion":10000,"x":0.3,"y":0.2}]} con x e y entre 0 y 1 (centro del billete).`;

type Shot = { file: string; folder: string; truth: number };
const shots: Shot[] = [];
for (const folder of readdirSync(DIR)) {
  const d = join(DIR, folder);
  if (!existsSync(d) || !statSync(d).isDirectory()) continue;
  for (const f of readdirSync(d)) if (/^\d+_.*\.(jpe?g|png|heic)$/i.test(f)) shots.push({ file: join(d, f), folder, truth: Number(f.split("_")[0]) });
}

function small(p: string) {
  const out = join(TMP, Buffer.from(p).toString("hex").slice(-40) + ".jpg");
  execFileSync("sips", ["-Z", "1800", "-s", "format", "jpeg", p, "--out", out], { stdio: "ignore" });
  return readFileSync(out);
}

function model(spec: string) {
  const [prov, id] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
  return prov === "openai" ? openai(id) : anthropic(id);
}

(async () => {
  for (const spec of models) {
    let exact = 0, ms = 0;
    console.log(`\n== ${spec}`);
    for (const s of shots) {
      const t0 = Date.now();
      try {
        const r = await generateText({
          model: model(spec),
          messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image", image: small(s.file) }] }],
        });
        const json = JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]) as { billetes: { denominacion: number }[] };
        const list = json.billetes;
        const n = list.length;
        const same = s.folder === "mixtas" ? 0 : list.filter((b) => String(b.denominacion) === s.folder).length;
        const ok = n === s.truth && (s.folder === "mixtas" || same === s.truth);
        if (ok) exact++;
        const by: Record<string, number> = {};
        for (const b of list) by[b.denominacion] = (by[b.denominacion] ?? 0) + 1;
        console.log(`${ok ? "OK " : "MAL"} ${s.folder}/${s.file.split("/").pop()}: real ${s.truth}, modelo ${n} ${JSON.stringify(by)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      } catch (e) {
        console.log(`ERR ${s.file.split("/").pop()}: ${(e as Error).message.slice(0, 120)}`);
      }
      ms += Date.now() - t0;
    }
    console.log(`-> exactas ${exact}/${shots.length}, ${(ms / shots.length / 1000).toFixed(1)}s por foto`);
  }
})();
