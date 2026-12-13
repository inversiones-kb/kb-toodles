import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { adminDb } from "@/config/firebase-admin";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { applyAnswer, applyBrandAnswer, applyConsolidation, type Department, type Family, type FamilyAnswer, mergeItems } from "@/utils/product-families";

// One Firestore doc per branch and department (the first two digits of the code), with its families and items as
// JSON strings: Firestore caps index entries per document, and a department is a few thousand products at most.
const col = () => adminDb!.collection("product_families");
const docId = (branch: BusinessBranch, dept: string) => `${branch}_${dept}`;

export async function readDepartment(branch: BusinessBranch, dept: string): Promise<Department> {
  const data = (await col().doc(docId(branch, dept)).get()).data();
  return { families: data ? JSON.parse(data.families) : [], items: data ? JSON.parse(data.items) : [] };
}

export const saveDepartment = (branch: BusinessBranch, dept: string, d: Department) =>
  col().doc(docId(branch, dept)).set({ families: JSON.stringify(d.families), items: JSON.stringify(d.items), updated_at: new Date().toISOString() });

const groupsCache = new Map<string, { at: number; groups: Map<string, { family: string; group: string }> }>();

/** The family and group each product sits in (code -> both), for the departments of these codes. Products without one are absent. */
export async function familiesOf(branch: BusinessBranch, codes: string[]) {
  const out = new Map<string, { family: string; group: string }>();
  for (const dept of new Set(codes.map((c) => c.slice(0, 2)))) {
    const key = `${branch}_${dept}`;
    let hit = groupsCache.get(key);
    if (!hit || Date.now() - hit.at > 5 * 60_000) {
      const d = await readDepartment(branch, dept);
      const groupOfFamily = new Map(d.families.map((f) => [f.name, f.group]));
      hit = { at: Date.now(), groups: new Map(d.items.flatMap((e) => (e.f && groupOfFamily.get(e.f) ? [[e.c, { family: e.f, group: groupOfFamily.get(e.f)! }] as const] : []))) };
      groupsCache.set(key, hit);
    }
    for (const [c, g] of hit.groups) out.set(c, g);
  }
  return out;
}

/** Just the group of each product. */
export async function groupsOf(branch: BusinessBranch, codes: string[]) {
  return new Map([...(await familiesOf(branch, codes))].map(([c, v]) => [c, v.group]));
}

export const FAMILY_MODEL = "claude-haiku-5-5";

const system = (known: Family[]) => `${
  known.length
    ? `FAMILIAS YA EXISTENTES (reutilízalas tal cual, con su mismo nombre, para los productos que son eso; solo crea una nueva si de verdad no cabe en ninguna): ${known.map((f) => `${f.name} [${f.group}]`).join(" | ")}.\n`
    : ""
}Agrupa estos productos de una tienda de papelería, juguetes y artículos varios en FAMILIAS DE REPOSICIÓN: productos que quien compra pediría juntos porque son el mismo tipo de artículo (material, formato, tamaño o presentación).
Reglas:
- Agrupa por QUÉ ES el producto, no por el material que menciona su nombre: un afiche de foami es un afiche, un tapete de foami es un tapete. El material (foami, plástico, madera...) es solo un atributo; una familia "de foami" es solo la del foami como material de manualidades (hojas, pliegos, resmas).
- El color es una variante dentro de la familia, no crea una familia nueva; tampoco el precio por sí solo.
- Los tamaños y formatos distintos (carta, oficio, 70x90, resma, 4 carta...) no se mezclan en una misma familia.
- Una familia puede tener un solo producto si de verdad es distinto a los demás: no lo metas en una familia parecida solo para que no quede solo.
- Nombre de familia corto (2 a 4 palabras) que describa el artículo, claro para la dueña ("Afiches", "Lapiceros", "Foami carta resma").
- Cada familia lleva "grupo": el grupo grande al que pertenece ("Foami", "Afiches", "Escritura"), para poder ver las hermanas juntas.
- Cada código aparece en exactamente una familia, o en "por_revisar". Si un producto no se puede ubicar con seguridad, ponlo en "por_revisar" con el motivo en pocas palabras; no adivines.
Responde SOLO un JSON: {"familias":[{"nombre":"...","grupo":"...","codigos":["..."]}],"por_revisar":[{"codigo":"...","motivo":"..."}]}`;

/** Asks the model to place one batch of products (code + name). Throws if the answer is not JSON. */
export async function askFamilies(products: { code: string; name: string }[], known: Family[]) {
  const { text, usage } = await generateText({
    model: createAnthropic()(FAMILY_MODEL),
    system: system(known),
    messages: [{ role: "user", content: products.map((p) => `${p.code} | ${p.name}`).join("\n") }],
  });
  const answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as FamilyAnswer;
  return { ...applyAnswer(products, answer, known), usage };
}

/** Classifies the products not placed yet, batch by batch (each batch sees the families found so far), saving after every batch. */
export async function classifyDepartment(
  branch: BusinessBranch,
  dept: string,
  products: { code: string; name: string }[],
  { batchSize = 100, seed = [], onBatch }: { batchSize?: number; seed?: Family[]; onBatch?: (info: { n: number; of: number; placed: number; review: number; families: number; ms: number; out: number }) => void } = {},
) {
  const saved = await readDepartment(branch, dept);
  const families = [...saved.families];
  for (const s of seed) if (!families.some((f) => f.name === s.name)) families.push({ ...s, ok: true });
  let items = saved.items;
  const done = new Set(items.map((e) => e.c));
  const todo = products.filter((p) => !done.has(p.code));
  const batches = Math.ceil(todo.length / batchSize);
  const failed: string[][] = [];

  for (let n = 0; n < batches; n++) {
    const part = todo.slice(n * batchSize, (n + 1) * batchSize);
    const started = Date.now();
    let result;
    for (let attempt = 0; attempt < 2 && !result; attempt++) result = await askFamilies(part, families).catch(() => undefined);
    if (!result) {
      failed.push(part.map((p) => p.code));
      continue;
    }
    families.splice(0, families.length, ...result.families);
    items = mergeItems(items, result.entries);
    await saveDepartment(branch, dept, { families, items });
    onBatch?.({
      n: n + 1,
      of: batches,
      placed: result.entries.filter((e) => e.s === "ai").length,
      review: result.entries.filter((e) => e.s === "review").length,
      families: families.length,
      ms: Date.now() - started,
      out: result.usage.outputTokens ?? 0,
    });
  }
  return { todo: todo.length, failed };
}

const reviewPrompt = `Revisa las FAMILIAS de productos de una tienda de papelería, juguetes y artículos varios. Una familia son productos que se piden con el mismo formato (unidad, piezas por bulto); un GRUPO es lo que se pide junto en el mismo pedido ("Bisturís", "Tijeras", "Lapiceros"), y puede tener varias familias.
Para cada familia devuelve:
- "grupo": el grupo de verdad, claro y no demasiado grande (no "Cortes" si hay bisturís, tijeras y cutters: son tres grupos). Reutiliza los nombres de grupo que ya existan.
- "fusionar_en": el nombre EXACTO de otra familia de la lista si es el mismo artículo y se pide igual (distinta marca, adorno o color no separan); si no, null.
Reglas: tamaños y formatos de verdad distintos no se fusionan (carta con oficio, 70x90 con 4 carta). Los repuestos no se fusionan con el artículo. Si dudas, no fusiones y deja la familia como está. Cada familia se fusiona en una que NO se fusione en otra.
Responde SOLO un JSON: {"familias":[{"nombre":"...","grupo":"...","fusionar_en":null}]}`;

/** Reviews a department's families in chunks of similar names, saving after each; what a person confirmed is never touched. */
export async function consolidateDepartment(branch: BusinessBranch, dept: string, products: { code: string; name: string }[], onChunk?: (info: { n: number; of: number; families: number }) => void) {
  const names = new Map(products.map((p) => [p.code, p.name]));
  let d = await readDepartment(branch, dept);
  const chunk = 120;
  const order = [...d.families].sort((a, b) => a.name.localeCompare(b.name)).map((f) => f.name);
  const chunks = Math.ceil(order.length / chunk);
  for (let n = 0; n < chunks; n++) {
    const part = new Set(order.slice(n * chunk, (n + 1) * chunk));
    const lines = d.families
      .filter((f) => part.has(f.name))
      .map((f) => {
        const mine = d.items.filter((e) => e.f === f.name);
        return `${f.name} [${f.group}] (${mine.length}): ${mine.slice(0, 3).map((e) => names.get(e.c) ?? e.c).join("; ")}`;
      });
    const groups = [...new Set(d.families.map((f) => f.group))].slice(0, 300).join(", ");
    const { text } = await generateText({ model: createAnthropic()(FAMILY_MODEL), system: `${reviewPrompt}\nGrupos que ya existen: ${groups}`, messages: [{ role: "user", content: lines.join("\n") }] });
    try {
      d = applyConsolidation(d, JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
      await saveDepartment(branch, dept, d);
    } catch {
      // A bad answer leaves this chunk as it was; run again to retry.
    }
    onChunk?.({ n: n + 1, of: chunks, families: d.families.length });
  }
  return d;
}

const brandPrompt = `Eres quien ordena el inventario de una tienda de papelería, juguetes y artículos varios. Todos estos productos son del MISMO GRUPO ("tipo de producto"). Tu trabajo es repartirlos en FAMILIAS: lo que se pide junto, con el mismo formato.
Reglas:
- Si el nombre trae una MARCA conocida (Offi-Esco, Primavera, Norma, Faber, Pelikan, Bernice, Kores, Sipega, Totto, ZP, etc.) y hay 3 o más productos de esa marca en este grupo: familia "<tipo> <marca>" (ej. "Calculadora Offi-Esco"). Si el formato o tamaño es realmente distinto (carta/oficio, 12 dígitos/científica), añade el formato.
- Si no hay marca, o la marca tiene solo 1 o 2 productos: familia por tipo y formato, sin marca (ej. "Calculadora de bolsillo"). No hagas familias de 1 producto si pueden ir en una general del tipo.
- Reutiliza EXACTAMENTE los nombres de familia que ya existen en la lista "Familias que ya existen" cuando el producto encaje. Mantén nombres cortos, en singular y con mayúscula inicial.
- Colores, adornos, personajes o variaciones menores NO separan familias.
- Devuelve TODOS los productos que te doy, con su código tal cual.
Responde SOLO un JSON: {"productos":[{"c":"codigo","familia":"..."}]}`;

/**
 * Third pass: inside each group, families by brand + type (or by format when there is no brand), so that a family is
 * what she orders together. Confirmed products are never moved. Saves after every call; a bad answer leaves that call as it was.
 */
export async function brandPass(branch: BusinessBranch, dept: string, products: { code: string; name: string }[], onStep?: (info: { group: string; n: number; of: number; families: number }) => void) {
  const names = new Map(products.map((p) => [p.code, p.name]));
  let d = await readDepartment(branch, dept);
  const groups = [...new Set(d.families.map((f) => f.group))];
  const size = 120;
  for (const group of groups) {
    const inGroup = new Set(d.families.filter((f) => f.group === group).map((f) => f.name));
    const todo = d.items.filter((e) => e.f && inGroup.has(e.f) && e.s !== "ok" && names.has(e.c)).sort((a, b) => names.get(a.c)!.localeCompare(names.get(b.c)!));
    if (todo.length < 2) continue;
    const calls = Math.ceil(todo.length / size);
    for (let n = 0; n < calls; n++) {
      const part = todo.slice(n * size, (n + 1) * size);
      const known = d.families.filter((f) => f.group === group).map((f) => f.name);
      const lines = part.map((e) => `${e.c} | ${names.get(e.c)}`).join("\n");
      try {
        const { text } = await generateText({
          model: createAnthropic()(FAMILY_MODEL),
          system: `${brandPrompt}\nGrupo: ${group}\nFamilias que ya existen: ${known.slice(0, 120).join("; ")}`,
          messages: [{ role: "user", content: lines }],
        });
        d = applyBrandAnswer(d, group, part.map((e) => e.c), JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
        await saveDepartment(branch, dept, d);
      } catch {
        // leave this call as it was
      }
      onStep?.({ group, n: n + 1, of: calls, families: d.families.length });
    }
  }
  return d;
}
