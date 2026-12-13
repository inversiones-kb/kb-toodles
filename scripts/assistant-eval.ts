// Runs fixed scenarios (single questions, follow-ups, order drafts) against one or more models and checks each
// answer against the data it came from: the figures in the text must be the ones on the card, a precise search
// must not bring in other products, an order draft must be a card and say what it holds. Prints one line per
// scenario and a summary per model (answers right, time, tokens). Use it before changing the prompt, the tools
// or the model: it reads the real catalogs and sales, so it needs the same .env.local as the app.
//   npx tsx --env-file=.env.local scripts/assistant-eval.ts [provider:model ...] [--verbose]
// With --tools it skips the model and only calls each tool once, to check the data without an API key.
import { askAssistant, DEFAULT_MODEL } from "../src/lib/assistant";
import { assistantTools } from "../src/lib/assistant-tools";
import type { Card } from "../src/utils/assistant";

type Result = { text: string; cards: Card[]; tools: string[] };
const sum = (items: { stock: Record<string, number> }[], branch: string) => items.reduce((n, i) => n + (i.stock[branch] ?? 0), 0);
// "1.066" in a text is 1066: drop the thousands dots before looking for a number.
const says = (text: string, n: number) => new RegExp(`(?<![\\d.,])${Math.round(n)}(?![\\d])`).test(text.replace(/(\d)\.(?=\d{3}\b)/g, "$1"));
const card = <T extends Card["type"]>(r: Result, type: T) => r.cards.find((c) => c.type === type) as Extract<Card, { type: T }> | undefined;

type Scenario = { name: string; say: string[]; check: (r: Result) => string[] };
const SCENARIOS: Scenario[] = [
  {
    name: "cajas: montos de hoy y cuadre de ayer, de las dos tiendas",
    say: ["¿Cómo van las cajas?"],
    check: (r) => [
      ...(r.tools.includes("cajas") && r.tools.includes("entradas") ? [] : ["debía consultar cajas y entradas"]),
      ...(/La Fría/.test(r.text) && /Colón/.test(r.text) ? [] : ["no habla de las dos tiendas"]),
    ],
  },
  {
    name: "foami carta p500: el total por tienda es el de la tarjeta",
    say: ["cuanto hay de foami carta p500"],
    check: (r) => {
      const c = card(r, "productos");
      if (!c) return ["sin tarjeta de productos"];
      return ["la-fria", "colon"].filter((b) => !says(r.text, sum(c.items, b))).map((b) => `falta el total de ${b} (${sum(c.items, b)})`);
    },
  },
  {
    name: "seguimiento: 'foami escar 4 carta' no trae otros productos",
    say: ["cuantos foami escarchado de 1000 pesos tengo", "y del foami escar 4 carta?"],
    check: (r) => {
      const c = card(r, "productos");
      if (!c) return ["sin tarjeta de productos"];
      const stray = c.items.filter((i) => !/ 4 CARTA /.test(` ${i.name} `));
      return [...(stray.length ? [`${stray.length} productos que no son 4 carta`] : []), ...(says(r.text, sum(c.items, "la-fria")) ? [] : ["falta el total de La Fría"])];
    },
  },
  {
    name: "ventas de lápices en noviembre: unidades por tienda",
    say: ["¿Cuánto se vendió de lápices en noviembre?"],
    check: (r) => {
      const c = card(r, "ventas");
      if (!c) return ["sin tarjeta de ventas"];
      return Object.entries(c.units).filter(([, n]) => !says(r.text, n as number)).map(([b, n]) => `falta ${b}: ${n}`);
    },
  },
  {
    name: "dólares desde la semana pasada: solo dólares, con tarjeta",
    say: ["cuántos dólares entraron desde la semana pasada hasta hoy"],
    check: (r) => [...(card(r, "entradas") ? [] : ["sin tarjeta de entradas"]), ...(/d[oó]lar|USD/i.test(r.text) ? [] : ["no habla de dólares"])],
  },
  {
    name: "precio del lapicero pointer",
    say: ["¿Qué precio tiene el lapicero pointer?"],
    check: (r) => [...(card(r, "productos") ? [] : ["sin tarjeta de productos"]), ...(/\$\s?\d/.test(r.text) ? [] : ["no da ningún precio"])],
  },
  {
    name: "cuánto pedir de boxer para dos meses: en piezas",
    say: ["para tener stock suficiente para dos meses de boxer ck algodon talla s, cuántos tendría que pedir?"],
    check: (r) => [...(/piezas/i.test(r.text) ? [] : ["no dice piezas"]), ...(r.cards.some((c) => c.type === "propuesta") ? ["no debía crear un borrador sin que se lo pidan"] : [])],
  },
  {
    name: "borrador: 15 docenas a 45000 (propone, no guarda)",
    say: ["crea un borrador de pedido para la fría de 15 docenas de boxer ck algodon talla s a 45000 pesos"],
    check: (r) => {
      const c = card(r, "propuesta");
      if (!c) return ["sin tarjeta de propuesta"];
      return [...(/docena/i.test(r.text) ? [] : ["no dice docenas"]), ...(c.total === 675000 ? [] : [`total ${c.total}, esperado 675000`]), ...(/guard(ado|é)/i.test(r.text) && !/para guardarlo|guárdalo|guardar/i.test(r.text) ? ["dice que ya guardó"] : [])];
    },
  },
  {
    name: "cambio sobre lo propuesto: 'mejor 15 docenas'",
    say: ["crea un borrador para la fría de 20 docenas de boxer ck algodon talla s a 45000 pesos", "mejor 15 docenas"],
    check: (r) => {
      const c = card(r, "propuesta");
      return !c ? ["sin tarjeta de propuesta"] : c.total === 675000 ? [] : [`total ${c.total}, esperado 675000`];
    },
  },
  {
    name: "precio: propone el cambio, no dice que ya cambió",
    say: ["cámbiale el precio al 090053 a 12 mil en colón"],
    check: (r) => {
      const c = card(r, "precio");
      if (!c) return ["sin tarjeta de precio"];
      return [...(c.price === 12000 ? [] : [`precio ${c.price}, esperado 12000`]), ...(/(ya (se )?cambi|qued[oó] (en|cambiado)|actualicé|cambié)/i.test(r.text) ? ["dice que ya cambió"] : [])];
    },
  },
  {
    name: "borrador: 5 de un color y 10 de otro, en una sola tarjeta",
    say: ["crea un borrador para la fría de 5 unidades de lente lect pasta econ 2.25 y 10 unidades de lente lect pasta econ 2.75"],
    check: (r) => {
      const rows = r.cards.flatMap((c) => (c.type === "propuesta" ? c.rows : []));
      const qty = (n: string) => rows.find((x) => x.name.includes(n))?.qty;
      return [...(qty("2.25") === 5 ? [] : [`2.25: ${qty("2.25")}, esperado 5`]), ...(qty("2.75") === 10 ? [] : [`2.75: ${qty("2.75")}, esperado 10`])];
    },
  },
  {
    name: "dos pedidos en un mensaje: uno por tienda",
    say: ["crea un borrador para la fría de 5 unidades de lente lect pasta econ 2.25 y otro pedido nuevo para colón de 3 unidades de imp lente pasta lectura 3.00"],
    check: (r) => {
      const rows = r.cards.flatMap((c) => (c.type === "propuesta" ? c.rows : []));
      const has = (n: string, branch: string, qty: number) => rows.some((x) => x.name.includes(n) && x.branch === branch && x.qty === qty);
      return [...(has("2.25", "la-fria", 5) ? [] : ["falta 5 de 2.25 en La Fría"]), ...(has("3.00", "colon", 3) ? [] : ["falta 3 de 3.00 en Colón"])];
    },
  },
  {
    name: "producto nuevo: pregunta el departamento y reserva un código de ese departamento",
    say: ["crea un pedido para la fría de 12 unidades de linterna solar, es un producto nuevo", "es del departamento lentes"],
    check: (r) => {
      const row = r.cards.flatMap((c) => (c.type === "propuesta" ? c.rows : [])).find((x) => /LINTERNA SOLAR/.test(x.name));
      return !row ? ["sin la fila de linterna solar"] : /^16\d{4}$/.test(row.newCode ?? "") ? [] : [`código ${row.newCode}, esperado uno de 16xxxx`];
    },
  },
  {
    name: "armar un grupo: no repite la tarjeta ni pregunta si lo arma",
    say: ["Arma el pedido del grupo Lentes de lectura, en las dos tiendas"],
    check: (r) => [
      ...(r.cards.some((c) => c.type === "pedir") ? ["repitió la tarjeta de qué pedir"] : []),
      ...(/¿(armo|lo armo|quieres que arme)/i.test(r.text) ? ["pregunta si lo arma en vez de hacerlo"] : []),
      ...(r.cards.some((c) => c.type === "propuesta") || /unidad|docena|paquete|bulto/i.test(r.text) ? [] : ["ni arma el borrador ni pregunta el formato"]),
    ],
  },
  {
    name: "pedidos en borrador",
    say: ["¿Qué pedidos están en borrador o pendientes?"],
    check: (r) => (r.tools.includes("pedidos") ? [] : ["no consultó pedidos"]),
  },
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
    const tools = assistantTools(cards) as unknown as Record<string, { execute: (input: object) => Promise<unknown> }>;
    for (const [name, input] of Object.entries(TOOL_CALLS)) {
      const started = Date.now();
      const out = await tools[name].execute(input);
      console.log(`\n## ${name} ${JSON.stringify(input)} · ${Date.now() - started} ms\n${JSON.stringify(out).slice(0, 700)}`);
    }
    const file = args[args.indexOf("--tools") + 1];
    if (file) (await import("node:fs")).writeFileSync(file, JSON.stringify(cards));
    return;
  }
  const verbose = args.includes("--verbose");
  const only = args.find((a) => a.startsWith("--only="))?.slice(7).toLowerCase();
  for (const spec of args.filter((a) => !a.startsWith("--")).length ? args.filter((a) => !a.startsWith("--")) : [DEFAULT_MODEL]) {
    console.log(`\n# ${spec}`);
    let clean = 0;
    const times: number[] = [];
    let tokens = 0;
    for (const scenario of SCENARIOS.filter((x) => !only || x.name.toLowerCase().includes(only))) {
      const started = Date.now();
      const turns: { role: "user" | "assistant"; text: string }[] = [];
      let last: Awaited<ReturnType<typeof askAssistant>> | null = null;
      let problems: string[];
      try {
        for (const say of scenario.say) {
          turns.push({ role: "user", text: say });
          last = await askAssistant(turns, spec);
          turns.push({ role: "assistant", text: last.text });
          tokens += (last.usage.inputTokens ?? 0) + (last.usage.outputTokens ?? 0);
        }
        problems = scenario.check({ text: last!.text, cards: last!.cards, tools: last!.tools.map((t) => t.split("(")[0]) });
      } catch (error) {
        problems = [`ERROR ${error instanceof Error ? error.message.slice(0, 200) : error}`];
      }
      const ms = Date.now() - started;
      times.push(ms);
      if (!problems.length) clean++;
      console.log(`${problems.length ? "FALLA" : "ok   "} ${(ms / 1000).toFixed(1).padStart(5)} s  ${scenario.name}${problems.length ? `\n         - ${problems.join("\n         - ")}` : ""}`);
      if (verbose && last) console.log(`         ${last.text.replace(/\n+/g, " ").slice(0, 400)}`);
    }
    times.sort((a, b) => a - b);
    console.log(`=> ${clean}/${times.length} sin problemas, mediana ${(times[Math.floor(times.length / 2)] / 1000).toFixed(1)} s, ${tokens} tokens`);
  }
}

main().then(() => process.exit(0));
