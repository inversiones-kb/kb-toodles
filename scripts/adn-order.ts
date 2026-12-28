// Loading one order into one store's ADN (skill `cargar-pedido-adn`). ADN itself is only read here.
//   order : npx tsx --env-file=.env.local scripts/adn-order.ts order <branch> "<supplier>" [--yes]
//           creates the app order from that store's invoices that have none yet, or adds them to the
//           order the other store already has for that supplier (one purchase, one order).
//   plan  : ... plan <orderId> <branch> <outDir> [--start 05=050504] [--rate 3600]
//           note rows and new codes, from the order's invoices as they are NOW. Writes plan.json and names.json.
//   verify: ... verify <plan.json> <noteNumber>     compares ADN with the plan after saving; if OK, saves product memory.
//   link  : ... link <plan.json> [--yes]            links new products to the other store's product of the same name.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { adminDb } from "../src/config/firebase-admin";
import { adnQuery } from "../src/lib/adn";
import { CATALOG_SQL } from "../src/lib/adn-inventory-queries";
import { INVOICES_COLLECTION } from "../src/lib/invoice-imports";
import { createOrder, ORDERS_COLLECTION, rememberOrder, saveOrder } from "../src/lib/orders-db";
import { readLinks, saveLinks } from "../src/lib/product-links";
import type { BusinessBranch } from "../src/types/businessBranch.types";
import { type InvoiceImport, joinStores, orderLinesOf, supplierGroup } from "../src/utils/invoice-import";
import { priceCode, setPriceCode } from "../src/utils/product-names";
import { orderBodySchema } from "../src/validations/purchase-order.validations";

type Row = { code: string; isNew: boolean; name: string; from: string | null; pcs: number; totalCop: number; usd: number; price: number | null; adnPrice: number | null; stock: number };
type Plan = { orderId: string; branch: BusinessBranch; supplier: string; rows: Row[]; pieces: number; totalUsd: number };

const args = process.argv.slice(2);
const flag = (name: string) => args.find((_, i) => args[i - 1] === name);
const invoices = async () => (await adminDb!.collection(INVOICES_COLLECTION).get()).docs.map((d) => ({ ...(d.data() as Omit<InvoiceImport, "id">), id: d.id }));
const bare = (name: string) => name.replace(/ P\d+(?:\.\d+)?$/, "").replace(/\s+/g, " ").trim();
const fail = (message: string): never => {
  throw new Error(message);
};

async function order(branch: BusinessBranch, supplier: string) {
  const mine = (await invoices()).filter((i) => i.branch === branch && !i.order_id && supplierGroup(i.proveedor) === supplierGroup(supplier));
  if (!mine.length) fail("No invoices without an order for that supplier and store.");
  const lines = orderLinesOf(mine, null, randomUUID);
  // Same supplier, last 7 days, nothing of this store in it yet: the same purchase. Older is another one.
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const same = (await adminDb!.collection(ORDERS_COLLECTION).get()).docs.find((d) => {
    const o = d.data();
    return !o.is_deleted && o.status !== "DRAFT" && o.created_at >= since && supplierGroup(o.supplier) === supplierGroup(supplier) && !o.branches.includes(branch);
  });
  console.log({ invoices: mine.length, lines: lines.length, joins: same?.id ?? "new order" });
  if (!args.includes("--yes")) return console.log("Preview. Add --yes to save.");
  const any = (await adminDb!.collection(ORDERS_COLLECTION).where("received_by", "==", "Facturas importadas").limit(1).get()).docs[0]?.data();
  const ref = same?.ref ?? adminDb!.collection(ORDERS_COLLECTION).doc();
  if (same) {
    const body = orderBodySchema.parse(same.data());
    const links = (await readLinks()).flat();
    const paired = (colon: string, laFria: string) => links.some((x) => x.codes.colon === colon && x.codes["la-fria"] === laFria);
    await saveOrder(same.ref, same.data(), { ...body, lines: joinStores(body.lines, lines, paired) });
  } else await createOrder(ref, any?.created_by ?? fail("No previous imported order to take the author from."), { ref: mine.map((i) => i.numero).filter(Boolean).join(", ").slice(0, 60), supplier: mine[0].proveedor, status: "SENT", received_by: "Facturas importadas", lines });
  const batch = adminDb!.batch();
  for (const i of mine) batch.update(adminDb!.collection(INVOICES_COLLECTION).doc(i.id), { order_id: ref.id });
  await batch.commit();
  console.log("ORDER", ref.id);
}

async function plan(orderId: string, branch: BusinessBranch, out: string) {
  const mine = (await invoices()).filter((i) => i.order_id === orderId && i.branch === branch);
  if (!mine.length) fail("That order has no invoices for that store.");
  const rate = Number(flag("--rate") ?? 3600);
  const catalog = new Map((await adnQuery(branch, CATALOG_SQL)).map((r) => [String(r.code), r]));
  const taken = new Set((await adnQuery(branch, "SELECT PDT_CODIGO c FROM adn_productos")).map((r) => String(r.c)));
  for (const d of (await adminDb!.collection("reserved_codes").where("branch", "==", branch).get()).docs) taken.add(String(d.data().code));
  const next = new Map<string, number>(args.flatMap((a, i) => (args[i - 1] === "--start" ? [[a.split("=")[0], Number(a.split("=")[1])] as [string, number]] : [])));
  const newCode = (dept: string) => {
    let n = next.get(dept) ?? Math.max(...[...taken].filter((c) => /^\d{6}$/.test(c) && c.startsWith(dept)).map(Number)) + 1;
    while (taken.has(String(n).padStart(6, "0"))) n++;
    next.set(dept, n + 1);
    return String(n).padStart(6, "0");
  };
  const rows = new Map<string, Row>();
  const problems: string[] = [];
  const made = new Map<string, string>(); // new name > its code: two invoice rows of one new product get one code
  for (const l of orderLinesOf(mine, null, randomUUID)) {
    const link = l.links[branch];
    const ppu = l.pieces_per_unit ?? (l.unit === "und" ? 1 : 0);
    const dept = l.note?.match(/depto (\d\d)/)?.[1];
    if (!ppu) problems.push(`${l.description}: unit "${l.unit}" without pieces per unit`);
    if (l.cost == null) problems.push(`${l.description}: no cost`);
    if (!link && !(dept && l.price && /PRODUCTO NUEVO/.test(l.note ?? ""))) problems.push(`${l.description}: neither linked nor a complete new product`);
    if (link && !catalog.has(link.code)) problems.push(`${l.description}: code ${link.code} is not in ADN`);
    if (problems.length) continue;
    const name = l.description.trim().toUpperCase();
    const code = link?.code ?? made.get(name) ?? newCode(dept!);
    if (!link) made.set(name, code);
    const adn = catalog.get(code);
    const row = rows.get(code) ?? { code, isNew: !link, name: l.description, from: adn ? String(adn.name) : null, pcs: 0, totalCop: 0, usd: 0, price: null, adnPrice: adn ? Number(adn.price) : null, stock: adn ? Number(adn.stock ?? 0) : 0 };
    // Rows of one code must agree: a silent "last one wins" loaded two different products as one.
    if (row.price && l.price && row.price !== l.price) problems.push(`${code}: two sale prices (${row.price} and ${l.price})`);
    row.pcs += l.qty[branch]! * ppu;
    row.totalCop += l.cost! * l.qty[branch]!;
    row.price = l.price ?? row.price;
    if (link && l.description !== link.name) row.name = l.description; // her "new name"
    rows.set(code, row);
  }
  if (problems.length) fail(`Fix in Facturas first:\n- ${problems.join("\n- ")}`);
  const list = [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
  for (const r of list) {
    // ADN cost: pesos per piece / rate, rounded UP to cents (owner rule).
    r.usd = Math.ceil(Math.round((r.totalCop / r.pcs / rate) * 1e6) / 1e4) / 100;
    const price = r.price ?? r.adnPrice;
    if (price) r.name = setPriceCode(r.name, price).name;
    if (r.name.length > 80) fail(`${r.code}: name over 80 characters`);
    if (price && r.totalCop / r.pcs >= price * 0.8) console.log(`CHECK ${r.code}: cost ${Math.round(r.totalCop / r.pcs)} against sale ${price} (wrong unit?)`);
  }
  if (problems.length) fail(`Fix in Facturas first:\n- ${problems.join("\n- ")}`);
  const result: Plan = { orderId, branch, supplier: mine[0].proveedor, rows: list, pieces: list.reduce((a, r) => a + r.pcs, 0), totalUsd: Math.round(list.reduce((a, r) => a + r.pcs * r.usd, 0) * 100) / 100 };
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/plan.json`, JSON.stringify(result, null, 1));
  const changes = list.filter((r) => !r.isNew && r.from !== r.name).map((r) => ({ code: r.code, from: r.from!, to: r.name }));
  writeFileSync(`${out}/names.json`, JSON.stringify({ branch, changes }, null, 1));
  for (const r of list) console.log(r.code, r.isNew ? "NEW" : "   ", String(r.pcs).padStart(5), r.usd.toFixed(2).padStart(7), r.price && r.price !== r.adnPrice ? `price ${r.adnPrice ?? "-"} > ${r.price}` : "", "|", r.name, r.from && r.from !== r.name ? `(was ${r.from})` : "");
  console.log({ rows: list.length, pieces: result.pieces, totalUsd: result.totalUsd, new: list.filter((r) => r.isNew).length, renames: changes.length });
}

async function verify(file: string, note: string) {
  const p = JSON.parse(readFileSync(file, "utf8")) as Plan;
  const codes = p.rows.map((r) => r.code);
  const marks = codes.map(() => "?").join(",");
  const catalog = new Map((await adnQuery(p.branch, CATALOG_SQL)).map((r) => [String(r.code), r]));
  const moved = new Map((await adnQuery(p.branch, `SELECT CODIGO c, SUM(CANTIDAD) q, MIN(COSTOT) cost FROM mov_productos_fechadec WHERE TIPODOC = 'NRC' AND NUMERO = ? AND CODIGO IN (${marks}) GROUP BY CODIGO`, [note, ...codes])).map((r) => [String(r.c), { q: Number(r.q), cost: Number(r.cost) }]));
  // ADN keeps the unit cost in its own currency: every row must be the planned dollars times one same rate.
  const rates = p.rows.filter((r) => moved.has(r.code)).map((r) => Math.round(moved.get(r.code)!.cost / r.usd));
  const rate = [...rates].sort((a, b) => rates.filter((x) => x === b).length - rates.filter((x) => x === a).length)[0];
  const barcodes = new Set((await adnQuery(p.branch, `SELECT BAR_UGR_PDT_CODIGO c FROM adn_barras WHERE BAR_UGR_PDT_CODIGO IN (${marks}) AND BAR_BARRA = BAR_UGR_PDT_CODIGO`, codes)).map((r) => String(r.c)));
  const bad: string[] = [];
  for (const r of p.rows) {
    const adn = catalog.get(r.code);
    const want = r.price ?? r.adnPrice;
    if (!adn) {
      bad.push(`${r.code}: not in ADN`);
      continue;
    }
    const row = moved.get(r.code);
    if (row?.q !== r.pcs) bad.push(`${r.code}: note has ${row?.q ?? 0} pieces, plan ${r.pcs}`);
    else if (Math.round(row.cost / r.usd) !== rate) bad.push(`${r.code}: cost in the note does not match ${r.usd} USD`);
    if (want && Math.round(Number(adn.price)) !== Math.round(want)) bad.push(`${r.code}: price ${adn.price}, plan ${want}`);
    if (String(adn.name) !== r.name) bad.push(`${r.code}: name "${adn.name}", plan "${r.name}"`);
    if (want && !String(adn.name).endsWith(priceCode(want))) bad.push(`${r.code}: P in the name does not match ${want}`);
    if (r.isNew && !barcodes.has(r.code)) bad.push(`${r.code}: no barcode`);
  }
  console.log(bad.length ? bad.join("\n") : `OK: ${p.rows.length} rows, ${p.pieces} pieces (check the USD total ${p.totalUsd} on screen)`);
  if (bad.length) process.exitCode = 1;
  else await remember(p);
}

// Unit, pieces, cost and supplier of what was just loaded. New products have no code on the order line yet:
// the plan has it, by name. One store per line, so pairs stay only in product_links.
async function remember(p: Plan) {
  const order = (await adminDb!.collection(ORDERS_COLLECTION).doc(p.orderId).get()).data()!;
  const key = (s: string) => bare(s.toUpperCase());
  const byName = new Map(p.rows.map((r) => [key(r.name), { code: r.code, name: r.name }]));
  const lines = (order.lines as ReturnType<typeof orderLinesOf>).flatMap((l) => {
    const mine = l.links[p.branch] ?? byName.get(key(l.description));
    const qty = l.qty[p.branch];
    return mine && qty ? [{ ...l, links: { [p.branch]: mine }, qty: { [p.branch]: qty }, pair_off: false }] : [];
  });
  await rememberOrder(adminDb!, { supplier: order.supplier, lines }, order.created_at);
  console.log(`memory: ${lines.length} lines`);
}

async function link(file: string) {
  const p = JSON.parse(readFileSync(file, "utf8")) as Plan;
  const other: BusinessBranch = p.branch === "colon" ? "la-fria" : "colon";
  const there = await adnQuery(other, CATALOG_SQL);
  for (const r of p.rows.filter((x) => x.isNew)) {
    const full = there.filter((x) => String(x.name) === r.name);
    const same = full.length === 1 ? full : there.filter((x) => bare(String(x.name)) === bare(r.name));
    if (same.length !== 1) continue;
    const codes = { [p.branch]: r.code, [other]: String(same[0].code) };
    console.log(JSON.stringify(codes), r.name);
    if (args.includes("--yes")) await saveLinks([codes]).then(() => console.log("  linked"), (e: Error) => console.log("  not linked:", e.message));
  }
}

(async () => {
  const [cmd, a, b, c] = args;
  if (cmd === "order") await order(a as BusinessBranch, b);
  else if (cmd === "plan") await plan(a, b as BusinessBranch, c);
  else if (cmd === "verify") await verify(a, b);
  else if (cmd === "link") await link(a);
  else console.log("usage: order <branch> <supplier> [--yes] | plan <orderId> <branch> <outDir> [--start NN=code] | verify <plan.json> <note> | link <plan.json> [--yes]");
  process.exit(process.exitCode ?? 0);
})().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
