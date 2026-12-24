import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { INVOICES_COLLECTION } from "@/lib/invoice-imports";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const num = z.number().finite().nullable();
const lineSchema = z.object({
  id: z.string().min(1).max(60),
  cantidad: num,
  unidad: z.string().max(30).nullable(),
  descripcion: z.string().max(200),
  precio_unitario: num,
  total_linea: num,
  dudoso: z.boolean().optional(),
  nota: z.string().max(400).optional(),
  revisada: z.boolean().optional(),
  grupo: z.string().max(40).nullable().optional(),
  link: z.object({ code: z.string().max(20), name: z.string().max(200) }).nullable().optional(),
  nuevo: z.boolean().optional(),
  nombre: z.string().max(80).nullable().optional(),
  departamento: z.string().regex(/^\d{2}$/).nullable().optional(),
  piezas: num.optional(),
  precio_venta: num.optional(),
  nombre_nuevo: z.string().max(80).nullable().optional(),
});
const body = z.object({
  branch: z.enum(BUSINESS_BRANCHES).nullable(),
  proveedor: z.string().max(120),
  numero: z.string().max(40),
  fecha: z.string().max(10),
  total_factura: num,
  tasa: num.optional(),
  moneda: z.enum(["USD", "COP"]).optional(),
  lineas: z.array(lineSchema).max(400),
});

// PUT /api/invoice-imports/:id — saves what she corrected in the screen (the whole editable part; last write wins).
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  const ref = adminDb.collection(INVOICES_COLLECTION).doc((await params).id);
  if (!(await ref.get()).exists) return NextResponse.json({ success: false, message: "Factura no encontrada" }, { status: 404 });
  await ref.update({ ...parsed.data, updated_at: new Date().toISOString() });
  return NextResponse.json({ success: true });
}
