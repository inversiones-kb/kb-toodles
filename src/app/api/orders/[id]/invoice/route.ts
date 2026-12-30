import { anthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import type { QueryDocumentSnapshot } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { invoiceBucket, INVOICES_COLLECTION } from "@/lib/invoice-imports";
import { suggestProducts, type Suggestion } from "@/lib/invoice-suggest";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { changeAliases } from "@/lib/product-aliases";
import { cachedLinks } from "@/lib/product-links";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import { DEFAULT_RATE, type InvoiceImport, type InvoiceLine, lineUnit, supplierGroup, unitPrice } from "@/utils/invoice-import";
import { linkedTo } from "@/utils/link-index";
import { currencyFor, statedClash, type InvoiceRow, type ScannedPage } from "@/utils/invoice-match";
import { INVOICE_PROMPT } from "@/utils/invoice-prompt";
import { canonicalUnit, normalizeName } from "@/utils/orders.utils";
import { learnedName } from "@/utils/product-match";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const num = z.number().finite().nullable().catch(null);
const text = z.string().catch("");
const readSchema = z.object({
  facturas: z.array(
    z.object({
      proveedor: text,
      numero: text,
      fecha: text,
      moneda: text,
      total_factura: num,
      comentarios: text,
      lineas: z.array(z.object({ cantidad: num, unidad: text, descripcion: text, referencia: text, precio_unitario: num, total_linea: num, piezas: num, fila: num, dudoso: z.boolean().catch(false), nota: text })),
    }),
  ),
});

async function orderOf(request: Request, params: Promise<{ id: string }>) {
  if (!(await adminUidOf(request)) || !adminDb) return null;
  const id = (await params).id;
  const data = (await adminDb.collection(ORDERS_COLLECTION).doc(id).get()).data();
  return data && !data.is_deleted ? ({ ...data, id } as PurchaseOrder) : null;
}

const pastInvoices = async (order: PurchaseOrder, suppliers: Set<string>) => {
  const everything = (await adminDb!.collection(INVOICES_COLLECTION).get()).docs.map((d) => d.data() as InvoiceImport);
  return { everything, past: everything.filter((i) => i.branch && (i.order_id === order.id || suppliers.has(supplierGroup(i.proveedor)))) };
};

// What memory and the order do not answer, the model suggests (amber, never applied by itself). Once for all the pages
// waiting, so a row is read along with those of the other pages. Each page is marked so it is asked only once.
async function suggestWaiting(order: PurchaseOrder, branch: BusinessBranch, waiting: QueryDocumentSnapshot[]) {
  if (!waiting.some((d) => d.data().unsuggested)) return;
  const pages = waiting.map((d) => ({ ref: d.ref, invoice: d.data() as InvoiceImport, rows: d.data().pending as InvoiceRow[], todo: !!d.data().unsuggested }));
  const supplier = order.supplier || pages[0].invoice.proveedor;
  const suppliers = new Set([order.supplier, ...pages.map((p) => p.invoice.proveedor)].filter(Boolean).map(supplierGroup));
  const { everything, past } = await pastInvoices(order, suppliers);
  const lines = order.lines;
  const unknown = pages.filter((p) => p.todo).flatMap((p) => p.rows.filter((r) => !r.product && !r.options && !lines.find((l) => l.id === r.line)?.links[branch]).map((r) => ({ row: r, rate: p.invoice.moneda === "COP" ? 1 : order.usd_rate || DEFAULT_RATE })));
  const examples = new Map<string, string>();
  for (const i of [...past, ...everything]) for (const l of i.lineas) if (l.link && examples.size < 80) examples.set(normalizeName(l.descripcion), `"${l.descripcion}" = ${l.link.name}`);
  // What this supplier sold before, in this store: from its earlier invoices and orders.
  const earlier = (await adminDb!.collection(ORDERS_COLLECTION).get()).docs.filter((d) => d.id !== order.id && !d.data().is_deleted && d.data().supplier && suppliers.has(supplierGroup(d.data().supplier)));
  const bought = [
    ...past.filter((i) => i.order_id !== order.id && i.branch === branch).flatMap((i) => i.lineas.flatMap((l) => (l.link ? [l.link.code] : []))),
    ...earlier.flatMap((d) => (d.data() as PurchaseOrder).lines.flatMap((l) => (l.links[branch] ? [l.links[branch]!.code] : []))),
  ];
  const suggested = await suggestProducts(
    branch,
    unknown.map(({ row: r, rate }) => {
      const per = r.unidad === "doc" ? 12 : r.unidad !== "und" && (r.piezas ?? 0) > 1 ? r.piezas! : 1;
      return { id: r.id, text: r.descripcion, cost: r.total !== null ? (r.total * rate) / (r.cantidad * per) : null };
    }),
    [...examples.values()],
    { supplier, texts: pages.flatMap((p) => p.invoice.lineas.map((l) => l.descripcion)), note: /\p{L}/u.test(order.ref ?? "") ? order.ref : undefined, bought },
  ).catch((error) => {
    console.error("Invoice suggestions failed", error);
    return new Map<string, Suggestion>();
  });
  for (const { row } of unknown) {
    const found = suggested.get(row.id);
    if (!found) continue;
    if (found.options.length) row.options = found.options;
    if (found.search) row.search = found.search;
  }
  await Promise.all(
    pages.filter((p) => p.todo).map((p) =>
      // Not if she threw the reading away meanwhile.
      adminDb!.runTransaction(async (t) => {
        if ((await t.get(p.ref)).data()?.pending) t.update(p.ref, { pending: p.rows, unsuggested: false });
      }),
    ),
  );
}

const scanBody = z.object({ branch: z.enum(BUSINESS_BRANCHES), file: z.string().max(6_000_000).regex(/^data:(image\/jpeg|application\/pdf);base64,/), at: z.number().int().positive().max(4_000_000_000_000).optional() });

// POST /api/orders/:id/invoice {branch, file} — reads ONE page (photo or PDF) of the supplier's invoice, keeps it with the order
// (collection invoice_imports, like the earlier imports) and says which order line each row is: what was linked before with this
// supplier first, then the model's guess. It changes nothing on the order: she confirms on screen.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const order = await orderOf(request, params);
  if (!order) return fail("Pedido no encontrado", 404);
  const parsed = scanBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Archivo no válido o muy grande", 400);
  const { branch, file, at } = parsed.data;
  const [head, base64] = file.split(",");
  const pdf = head.includes("pdf");
  const data = Buffer.from(base64, "base64");

  // Every line, not only this store's: the other store's invoice of the same purchase joins the same lines.
  const lines = order.lines.filter((l) => !l.found?.[branch]);
  const list = lines.map((l, i) => `${i + 1}. ${l.description}${l.qty[branch] ? ` (${l.qty[branch]} ${l.unit})` : ""}`).join("\n");
  let read: z.infer<typeof readSchema>;
  try {
    const r = await generateText({
      model: anthropic("claude-sonnet-5-5"),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `${INVOICE_PROMPT}${list ? `\n\nEsta factura es de este pedido. Productos:\n${list}` : ""}\nEn cada línea agrega "fila": el número del producto del pedido que es, solo si es claramente el mismo; si no, null. Agrega "piezas": cuántas unidades trae cada unidad cobrada, solo si la factura lo escribe (por ejemplo "x24"); si no, null.`,
            },
            pdf ? { type: "file", data, mediaType: "application/pdf" } : { type: "image", image: data },
          ],
        },
      ],
    });
    read = readSchema.parse(JSON.parse(r.text.match(/\{[\s\S]*\}/)![0]));
  } catch (error) {
    console.error("Invoice read failed", error);
    return fail("No se pudo leer la factura. Toma la foto de nuevo, con buena luz.", 502);
  }
  // `row` is the place on the paper, counted before unreadable rows are dropped.
  const found = read.facturas.flatMap((f) => f.lineas).map((l, i) => ({ ...l, row: i + 1 })).filter((l) => l.descripcion && (l.cantidad ?? 0) > 0);
  if (!found.length) return fail("No se ven productos en la foto.", 422);

  // Memory: how this supplier wrote a product on earlier invoices, and which code it was.
  const suppliers = new Set([order.supplier, ...read.facturas.map((f) => f.proveedor)].filter(Boolean).map(supplierGroup));
  const { past } = await pastInvoices(order, suppliers);
  past.sort((a, b) => Number(b.branch === branch) - Number(a.branch === branch));
  const links = await cachedLinks();
  type Known = { line: string | null; product: { code: string; name: string } | null; piezas: number | null };
  // Every product that text ever was with this supplier: "moñas" may be several, and then none is taken for granted.
  const memory = (descripcion: string): Known[] => {
    const key = normalizeName(descripcion);
    const out = new Map<string, Known>();
    for (const inv of key ? past : []) {
      for (const old of inv.lineas) {
        if (!old.link || normalizeName(old.descripcion) !== key) continue;
        const from = inv.branch!;
        for (const link of [old.link, ...(old.also ?? [])]) {
          // The other store's code for it: the confirmed product link.
          const twin = from === branch ? null : linkedTo(links, from, link.code, branch);
          const product = from === branch ? link : twin ? { code: twin, name: link.name } : null;
          const mine = lines.find((l) => l.links[from]?.code === link.code || (product && l.links[branch]?.code === product.code));
          const found = mine?.links[branch] ?? product;
          const id = found?.code ?? mine?.id;
          if (id && !out.has(id)) out.set(id, { line: mine?.id ?? null, product: found, piezas: old.piezas ?? null });
        }
      }
    }
    return [...out.values()];
  };

  const doc = adminDb!.collection(INVOICES_COLLECTION).doc();
  const lineas: InvoiceLine[] = found.map((l, i) => ({
    id: `${doc.id}-${i + 1}`,
    cantidad: l.cantidad,
    unidad: l.unidad || null,
    descripcion: l.descripcion.slice(0, 200),
    precio_unitario: l.precio_unitario,
    total_linea: l.total_linea,
    // A dozen is 12: the model sometimes writes there how many single pieces the row adds up to.
    piezas: canonicalUnit(l.unidad) === "doc" ? 12 : l.piezas,
    dudoso: l.dudoso,
    nota: l.nota,
  }));
  const head0 = read.facturas[0];
  const photo_path = `invoices/${doc.id}${pdf ? ".pdf" : ".jpg"}`;
  await invoiceBucket().file(photo_path).save(data, { contentType: pdf ? "application/pdf" : "image/jpeg" });
  const invoice: Omit<InvoiceImport, "id"> = {
    archivo: photo_path,
    branch,
    proveedor: order.supplier || head0.proveedor,
    numero: head0.numero,
    fecha: head0.fecha,
    moneda: currencyFor(head0.moneda, lineas.map(unitPrice)),
    lineas,
    total_factura: head0.total_factura,
    comentarios: head0.comentarios,
    photo_path,
    photo_type: pdf ? "application/pdf" : "image/jpeg",
    order_id: order.id,
  };
  const rows: InvoiceRow[] = lineas.map((l, i) => {
    const matches = memory(l.descripcion);
    const known = matches.length === 1 ? matches[0] : null;
    const several = matches.length > 1 ? matches.flatMap((m) => (m.product ? [m.product] : [])).slice(0, 40) : [];
    const guess = found[i].fila ? (lines[found[i].fila! - 1]?.id ?? null) : null;
    return {
      invoice: doc.id,
      id: l.id,
      row: found[i].row,
      ...(found[i].referencia ? { ref: found[i].referencia!.slice(0, 40) } : {}),
      descripcion: l.descripcion,
      cantidad: l.cantidad!,
      unidad: lineUnit(l),
      piezas: lineUnit(l) === "doc" ? 12 : (l.piezas ?? known?.piezas ?? null),
      total: l.total_linea ?? (unitPrice(l) !== null ? unitPrice(l)! * l.cantidad! : null),
      line: known ? known.line : several.length ? null : guess,
      ...(several.length ? { options: several, ambiguous: true } : {}),
      product: known?.product ?? null,
      how: known ? "known" : guess && !several.length ? "suggested" : null,
      stated: statedClash(l.cantidad, l.precio_unitario, l.total_linea, lineUnit(l) === "doc" ? 12 : (l.piezas ?? null)),
    };
  });
  // `pending` is the reading she has not confirmed yet: closing the screen, or the whole app, never loses it.
  // Pages are read at the same time: `at`, when each was chosen, keeps them in order.
  await doc.set({ ...invoice, pending: rows, unsuggested: true, created_at: new Date(at ?? Date.now()).toISOString() });
  return NextResponse.json({ success: true, currency: invoice.moneda, rows });
}

const docsOf = async (order: PurchaseOrder, branch: string | null) =>
  (await adminDb!.collection(INVOICES_COLLECTION).where("order_id", "==", order.id).get()).docs.filter((d) => d.data().branch === branch);
const readingsOf = async (order: PurchaseOrder, branch: string | null) => (await docsOf(order, branch)).filter((d) => d.data().pending);

// GET /api/orders/:id/invoice?branch= — what was read for that store and is still waiting for her (`rows`), and the pages she
// already confirmed (`done`, with their photo and the product each row was given).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const order = await orderOf(request, params);
  if (!order) return fail("Pedido no encontrado", 404);
  const branch = z.enum(BUSINESS_BRANCHES).safeParse(new URL(request.url).searchParams.get("branch"));
  if (!branch.success) return fail("Datos inválidos", 400);
  const find = async () => (await docsOf(order, branch.data)).sort((a, b) => String(a.data().created_at).localeCompare(String(b.data().created_at)));
  let docs = await find();
  if (docs.some((d) => d.data().pending && d.data().unsuggested)) {
    await suggestWaiting(order, branch.data, docs.filter((d) => d.data().pending));
    docs = await find();
  }
  const waiting = docs.filter((d) => d.data().pending);
  // A thrown away reading has no linked row: it is not shown again.
  const confirmed = docs.map((d) => d.data() as InvoiceImport).filter((i) => i.lineas.some((l) => l.link) || !!(i as { used?: boolean }).used);
  const done: ScannedPage[] = await Promise.all(
    confirmed.map(async (i) => ({
      url: i.photo_path ? await invoiceBucket().file(i.photo_path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 }).then(([u]) => u).catch(() => "") : "",
      pdf: i.photo_type === "application/pdf",
      rows: i.lineas.map((l) => ({ id: l.id, descripcion: l.descripcion, cantidad: l.cantidad, unidad: lineUnit(l), piezas: lineUnit(l) === "doc" ? 12 : (l.piezas ?? null), product: l.link ? `${l.link.name} · ${l.link.code}` : "" })),
    })),
  );
  return NextResponse.json({ success: true, currency: waiting[0]?.data().moneda ?? "USD", supplier: String(docs[0]?.data().proveedor ?? ""), numero: String(docs[0]?.data().numero ?? ""), rows: waiting.flatMap((d) => d.data().pending as InvoiceRow[]), done });
}

// DELETE /api/orders/:id/invoice?branch=[&used=1] — the reading is no longer waiting: thrown away, or (`used`) turned into
// order lines, which keeps its photo in sight.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const order = await orderOf(request, params);
  if (!order) return fail("Pedido no encontrado", 404);
  const query = new URL(request.url).searchParams;
  const docs = await readingsOf(order, query.get("branch"));
  await Promise.all(docs.map((d) => d.ref.update({ pending: null, ...(query.get("used") ? { used: true } : {}) })));
  return NextResponse.json({ success: true });
}

const linkBody = z.object({ currency: z.enum(["COP", "USD"]).optional(), rows: z.array(z.object({ invoice: z.string().max(60), id: z.string().max(80), link: z.object({ code: z.string().max(20), name: z.string().max(200) }), also: z.array(z.object({ code: z.string().max(20), name: z.string().max(200) })).max(40).optional(), piezas: z.number().positive().max(1_000_000).nullable() })).max(600) });

// PUT /api/orders/:id/invoice {rows} — what she confirmed: each invoice row keeps the product she gave it, which is what the
// next invoice of this supplier is matched with.
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const order = await orderOf(request, params);
  if (!order) return fail("Pedido no encontrado", 404);
  const parsed = linkBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);

  for (const id of new Set(parsed.data.rows.map((r) => r.invoice))) {
    const ref = adminDb!.collection(INVOICES_COLLECTION).doc(id);
    const inv = (await ref.get()).data() as InvoiceImport | undefined;
    if (!inv || inv.order_id !== order.id || !inv.branch) continue;
    const lineas = inv.lineas.map((l) => {
      const mine = parsed.data.rows.find((r) => r.invoice === id && r.id === l.id);
      return mine ? { ...l, link: mine.link, also: mine.also ?? [], piezas: mine.piezas ?? l.piezas ?? null, revisada: true } : l;
    });
    await ref.update({ lineas, pending: null, ...(parsed.data.currency ? { moneda: parsed.data.currency } : {}) });
    await changeAliases(inv.branch, (all) => {
      for (const r of parsed.data.rows.filter((x) => x.invoice === id)) {
        const said = inv.lineas.find((l) => l.id === r.id);
        const name = said && learnedName(said.descripcion, r.link.name);
        if (name) for (const p of [r.link, ...(r.also ?? [])]) all[p.code] = [...(all[p.code] ?? []), name];
      }
    }).catch((error) => console.error("Other names failed to save", error));
  }
  return NextResponse.json({ success: true });
}

const againBody = z.object({ branch: z.enum(BUSINESS_BRANCHES), text: z.string().trim().min(2).max(200), cost: z.number().positive().nullable() });

// PATCH /api/orders/:id/invoice {branch, text, cost} — suggestions again for one row whose name she corrected. Saves nothing.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const order = await orderOf(request, params);
  if (!order) return fail("Pedido no encontrado", 404);
  const parsed = againBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, text, cost } = parsed.data;
  const found = await suggestProducts(branch, [{ id: "row", text, cost }], [], { supplier: order.supplier, texts: order.lines.map((l) => l.description), note: /\p{L}/u.test(order.ref ?? "") ? order.ref : undefined });
  // Nothing at all means the model did not answer: what was on screen stays.
  const row = found.get("row");
  return row ? NextResponse.json({ success: true, ...row }) : fail("No encontré sugerencias", 404);
}
