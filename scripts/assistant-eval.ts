// Runs the owner's usual questions against one or more models and prints answer, tools, tokens and time.
//   npx tsx --env-file=.env.local scripts/assistant-eval.ts anthropic:claude-haiku-5-5 openai:gpt-6-luna
// With --tools it skips the model and only calls each tool once, to check the data without an API key.
import { askAssistant, DEFAULT_MODEL } from "../src/lib/assistant";
import { assistantTools } from "../src/lib/assistant-tools";
import type { Card } from "../src/utils/assistant";

const QUESTIONS = [
  "¿Cómo van las cajas?",
  "¿Cuánto queda de foamis?",
  "¿Cuánto se vendió de lápices en noviembre?",
  "¿Qué precio tiene el lapicero pointer?",
  "¿Qué productos tienen stock bajo?",
  "¿Qué pedidos están en borrador o pendientes?",
  "¿Qué conviene pedir de papelería?",
];

const TOOL_CALLS: Record<string, object> = {
  cajas: {},
  productos: { texto: "foamis" },
  ventas: { texto: "lapices", desde: "2026-10-01", hasta: "2026-11-30" },
  stock_bajo: { grupo: "papeleria" },
  que_pedir: {},
  pedidos: { cuales: "recientes" },
};

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--tools")) {
    const cards: Card[] = [];
    const tools = assistantTools("la-fria", cards) as unknown as Record<string, { execute: (input: object) => Promise<unknown> }>;
    for (const [name, input] of Object.entries(TOOL_CALLS)) {
      const started = Date.now();
      const out = await tools[name].execute(input);
      console.log(`\n## ${name} ${JSON.stringify(input)} · ${Date.now() - started} ms\n${JSON.stringify(out).slice(0, 700)}`);
    }
    const file = args[args.indexOf("--tools") + 1];
    if (file) (await import("node:fs")).writeFileSync(file, JSON.stringify(cards));
    return;
  }
  for (const spec of args.length ? args : [DEFAULT_MODEL]) {
    console.log(`\n# ${spec}`);
    for (const question of QUESTIONS) {
      const started = Date.now();
      try {
        const a = await askAssistant("la-fria", [{ role: "user", text: question }], spec);
        console.log(`\n> ${question}\n${a.text}\n[${a.tools.join(" ")}] ${a.usage.inputTokens}/${a.usage.outputTokens} tokens, ${Date.now() - started} ms`);
      } catch (error) {
        console.log(`\n> ${question}\nERROR ${error instanceof Error ? error.message.slice(0, 300) : error}`);
      }
    }
  }
}

main().then(() => process.exit(0));
