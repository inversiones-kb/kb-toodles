import { NextResponse } from "next/server";
import { z } from "zod";
import { printRaw } from "@/lib/label-printer";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { labelsZpl } from "@/utils/label-zpl";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({
  branch: z.enum(BUSINESS_BRANCHES),
  items: z.array(z.object({ code: z.string().regex(/^[0-9A-Za-z-]{1,20}$/), name: z.string().max(120), qty: z.number().int().min(1).max(1000) })).min(1).max(200),
});

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST /api/labels/print — admins only: the labels come out of the store's depot printer.
export async function POST(request: Request) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, items } = parsed.data;
  if (items.reduce((sum, item) => sum + item.qty, 0) > 2000) return fail("Son demasiadas etiquetas de una vez (máximo 2000)", 400);
  const sent = await printRaw(branch, labelsZpl(items));
  if (sent === "unset") return fail("Esta tienda no tiene impresora configurada", 409);
  if (sent !== "ok") return fail("La impresora del depósito no responde. Revisa que la computadora esté encendida.", 502);
  return NextResponse.json({ success: true });
}
