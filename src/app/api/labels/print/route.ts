import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { printerUp, printRaw } from "@/lib/label-printer";
import { ORDERS_COLLECTION } from "@/lib/orders-db";
import { signalReception } from "@/lib/reception-signal";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";
import { labelOrder, labelsZpl } from "@/utils/label-zpl";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({
  branch: z.enum(BUSINESS_BRANCHES),
  /** When they are a received order's, they are marked on it. */
  order_id: z.string().regex(/^[A-Za-z0-9]{1,40}$/).optional(),
  items: z.array(z.object({ code: z.string().regex(/^[0-9A-Za-z-]{1,20}$/), name: z.string().max(120), qty: z.number().int().min(1).max(1000) })).min(1).max(200),
});

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST /api/labels/print — admins only: the labels come out of the store's depot printer.
// GET /api/labels/print?branch= — whether that store's printer computer answers, asked when she opens a print sheet.
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const branch = z.enum(BUSINESS_BRANCHES).safeParse(new URL(request.url).searchParams.get("branch"));
  if (!branch.success) return NextResponse.json({ success: false, message: "Tienda inválida" }, { status: 400 });
  return NextResponse.json({ success: true, up: await printerUp(branch.data) });
}

export async function POST(request: Request) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, items, order_id } = parsed.data;
  if (items.reduce((sum, item) => sum + item.qty, 0) > 2000) return fail("Son demasiadas etiquetas de una vez (máximo 2000)", 400);
  const order = order_id ? ((await adminDb?.collection(ORDERS_COLLECTION).doc(order_id).get())?.data() as PurchaseOrder | undefined) : undefined;
  const sent = await printRaw(branch, labelsZpl(items, branch, order && labelOrder(order, branch)));
  if (sent === "unset") return fail("Esta tienda no tiene impresora configurada", 409);
  if (sent !== "ok") return fail("La impresora del depósito no responde. Revisa que la computadora esté encendida.", 502);
  // The labels already came out: a mark that fails to save is not a failed print.
  if (order_id) await adminDb?.collection(ORDERS_COLLECTION).doc(order_id).update(Object.fromEntries(items.map((i) => [`labels_printed.${branch}.${i.code}`, i.qty]))).catch((error) => console.error("Label mark failed", error));
  // The employee's list moves to "Por etiquetar" on its own.
  if (order_id) await signalReception([branch]);
  return NextResponse.json({ success: true });
}
