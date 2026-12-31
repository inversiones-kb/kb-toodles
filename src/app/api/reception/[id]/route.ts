import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getStorage } from "firebase-admin/storage";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { getAdminApp } from "@/config/firebase-admin-app";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { factorOf, receptionEmployee, receptionLines } from "@/lib/reception";
import { signalReception } from "@/lib/reception-signal";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { labelStep } from "@/utils/label-status";
import { canCount, derive, isCounted, stageOf, wantsPhoto } from "@/utils/order-stage";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

const bodySchema = z.object({
  branch: z.string(),
  doc_number: z.coerce.number(),
  /** "get" reads the lines; "arrive" says the goods are in the warehouse; "save" stores the count (units by line id); "photo" stores the picture of one product; */
  /** "labels" lists what to label once reviewed and "stuck" says it is done; */
  /** "add" a product that is not on the list (count, name, image); "remove" takes back one added. */
  action: z.enum(["get", "arrive", "save", "photo", "add", "remove", "labels", "stuck"]),
  count: z.number().positive().max(99_999).optional(),
  name: z.string().max(80).optional(),
  done: z.boolean().optional(),
  counts: z.record(z.string(), z.number().nonnegative().max(1_000_000)).optional(),
  line_id: z.string().max(60).optional(),
  /** JPEG as a data URL, already reduced by the phone. */
  image: z.string().max(1_500_000).optional(),
});

const bucket = () => getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);

// POST /api/reception/:id — one store's side of an order, for the warehouse employee (identified by ID number, which links to payroll).
// They say the goods arrived, count them and photograph each product. The ordered amount is never sent: the count is blind.
export async function POST(request: Request, ctx: Ctx) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, doc_number, action, done, counts, line_id, image, count, name } = parsed.data;
  const me = await receptionEmployee(branch, doc_number);
  if (!me) return fail("No encontramos esa cédula en esta tienda.", 404);
  const ref = adminDb!.collection(ORDERS_COLLECTION).doc((await ctx.params).id);
  const data = (await ref.get()).data();
  if (!data || data.is_deleted) return fail("Pedido no encontrado", 404);
  const order = { id: ref.id, ...data } as PurchaseOrder;
  const b = branch as BusinessBranch;
  const stage = stageOf(order, b);

  if (action === "get") {
    return NextResponse.json({
      success: true,
      order: { ref: order.ref, supplier: order.supplier, stage, reception: order.reception?.[b] ?? null },
      // One-hour links so the employee sees the photos already taken. A failed link only hides the thumbnail.
      lines: await Promise.all(
        receptionLines(order, b).map(async (l) => {
          const path = order.lines.find((x) => x.id === l.id)?.photo?.[b];
          if (!path) return l;
          const url = await bucket().file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 }).then(([u]) => u).catch(() => undefined);
          return { ...l, photo_url: url };
        }),
      ),
    });
  }
  if (action === "labels" || action === "stuck") {
    if (labelStep(order, b) !== "stick") return fail("Este pedido no tiene etiquetas por pegar", 409);
    if (action === "stuck") {
      await ref.update({ [`labels_stuck.${b}`]: { at: new Date().toISOString(), by: me.name, employee_id: me.id } });
      await signalReception([b]);
      return NextResponse.json({ success: true });
    }
    // As many as came out of the printer: that is what there is to stick.
    const items = await Promise.all(
      Object.entries(order.labels_printed?.[b] ?? {}).map(async ([code, qty]) => {
        const line = order.lines.find((l) => l.links[b]?.code === code && l.photo?.[b]) ?? order.lines.find((l) => l.links[b]?.code === code);
        const path = line?.photo?.[b];
        const photo_url = path ? await bucket().file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 }).then(([u]) => u).catch(() => undefined) : undefined;
        return { code, qty, name: line?.links[b]?.name ?? code, photo_url };
      }),
    );
    return NextResponse.json({ success: true, supplier: order.supplier, items });
  }
  if (stage !== "SENT" && stage !== "ARRIVED" && stage !== "COUNTED") return fail("Este pedido ya fue revisado", 409);
  const now = new Date().toISOString();
  /** Reads and writes in one transaction: a photo and a count arriving together must not erase each other. */
  const write = (change: (o: PurchaseOrder) => Partial<PurchaseOrder> | string) =>
    adminDb!.runTransaction(async (tx) => {
      const current = { id: ref.id, ...(await tx.get(ref)).data() } as PurchaseOrder;
      const fields = change(current);
      if (typeof fields === "string") return fields;
      const arrival = { ...current.arrival, [b]: current.arrival?.[b] ?? { at: now, by: me.name, employee_id: me.id } };
      const next = { ...current, ...fields, arrival };
      // The order's status and stages are kept in step with what changed.
      tx.update(ref, { ...fields, arrival, ...derive(next), updated_at: now, ...(derive(next).status !== "SENT" ? { received_at: current.received_at ?? now } : {}) });
      return null;
    });

  const locked = (o: PurchaseOrder, l: PurchaseOrder["lines"][number]) => !canCount(o.reception?.[b], { id: l.id, recount: !!l.recount?.[b] });
  const LOCKED = "El conteo ya se terminó";

  if (action === "arrive") {
    await write(() => ({}));
    await signalReception([b]);
    return NextResponse.json({ success: true });
  }

  if (action === "add") {
    const m = image?.match(/^data:image\/jpeg;base64,(.+)$/);
    if (!count || !m) return fail("Falta la foto o la cantidad", 400);
    const lineId = randomUUID();
    const path = `reception/${b}/${order.id}/${lineId}.jpg`;
    await bucket().file(path).save(Buffer.from(m[1], "base64"), { contentType: "image/jpeg" });
    await write((o) => ({
      lines: [
        ...o.lines,
        { id: lineId, description: name?.trim().toUpperCase() || "Producto sin nombre", group: "", links: {}, qty: { [b]: count }, unit: "und", note: "", ordered: { [b]: 0 }, unbilled: { [b]: true }, found: { [b]: true }, counted: { [b]: count }, photo: { [b]: path }, photo_at: { [b]: now } },
      ],
    }));
    await signalReception([b]);
    return NextResponse.json({ success: true });
  }

  if (action === "remove") {
    if (order.reception?.[b]?.done) return fail(LOCKED, 409);
    await write((o) => ({ lines: o.lines.filter((l) => !(l.id === line_id && l.found?.[b])) }));
    await signalReception([b]);
    return NextResponse.json({ success: true });
  }

  if (action === "photo") {
    const line = order.lines.find((l) => l.id === line_id && (l.qty[b] ?? 0) > 0);
    const m = image?.match(/^data:image\/jpeg;base64,(.+)$/);
    if (!line || !m) return fail("Foto inválida", 400);
    if (locked(order, line) && !wantsPhoto(line, b)) return fail(LOCKED, 409);
    const path = `reception/${b}/${order.id}/${line.id}.jpg`;
    await bucket().file(path).save(Buffer.from(m[1], "base64"), { contentType: "image/jpeg" });
    await write((o) => ({ lines: o.lines.map((l) => (l.id === line.id ? { ...l, photo: { ...l.photo, [b]: path }, photo_at: { ...l.photo_at, [b]: now } } : l)) }));
    await signalReception([b]);
    return NextResponse.json({ success: true });
  }

  const problem = await write((o) => {
    // A line asked to be counted again is cleared by counting it again. Counting is also proof the goods arrived.
    if (o.lines.some((l) => counts?.[l.id] !== undefined && locked(o, l))) return LOCKED;
    const lines = o.lines.map((l) => {
      const n = counts?.[l.id];
      if (n === undefined || !(l.qty[b] ?? 0)) return l;
      const f = factorOf(l);
      return { ...l, ...(l.merged?.[b] ? { merged: { ...l.merged, [b]: 0 } } : {}), counted: { ...l.counted, [b]: f ? n / f : n }, recount: { ...l.recount, [b]: false } };
    });
    const mine = lines.filter((l) => (l.qty[b] ?? 0) > 0);
    if (done && mine.some((l) => !isCounted(l, b))) return "Faltan productos por contar";
    if (done && mine.some((l) => !l.photo?.[b])) return "Falta la foto de algún producto";
    const before = o.reception?.[b];
    const asked = o.lines.filter((l) => (l.qty[b] ?? 0) > 0 && l.recount?.[b]).map((l) => l.id);
    // Counting again what the admin asked for reopens those lines only, until the employee finishes again.
    const redo = !done && (before?.done || before?.redo?.length) ? [...new Set([...(before.redo ?? []), ...asked])] : [];
    const finished = (done ?? (!!before?.done && !asked.length)) && mine.every((l) => isCounted(l, b));
    return { lines, reception: { ...o.reception, [b]: { by: me.name, employee_id: me.id, at: now, done: finished, ...(redo.length ? { redo } : {}) } } };
  });
  if (!problem) await signalReception([b]);
  return problem ? fail(problem, problem === LOCKED ? 409 : 400) : NextResponse.json({ success: true });
}
