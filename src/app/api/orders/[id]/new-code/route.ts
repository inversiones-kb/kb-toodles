import { NextResponse } from "next/server";
import { z } from "zod";
import { adnQuery } from "@/lib/adn";
import { adminUidOf } from "@/lib/require-admin";
import { reserveCode, reservedCodes } from "@/lib/reserved-codes";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { nextCode } from "@/utils/new-products";

const bodySchema = z.object({ branch: z.enum(BUSINESS_BRANCHES), line_id: z.string().max(60), dept: z.string().regex(/^\d{2}$/), name: z.string().max(200) });
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

// POST /api/orders/:id/new-code — holds the next free code of a department for a product of this order that is not in ADN yet.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, line_id, dept, name } = parsed.data;
  try {
    // Every code ADN ever had, inactive products included.
    const used = (await adnQuery(branch, "SELECT PDT_CODIGO c FROM adn_productos WHERE PDT_CODIGO LIKE ?", [`${dept}%`])).map((r) => String(r.c));
    const code = nextCode(dept, used, await reservedCodes(branch, dept));
    if (!code) return fail("Ese departamento no tiene códigos libres", 409);
    if (!(await reserveCode(branch, code, name, `${(await params).id}_${line_id}_${branch}`))) return fail("Otro producto tomó ese código, intenta de nuevo", 409);
    return NextResponse.json({ success: true, code });
  } catch {
    return fail("No se pudo consultar ADN", 502);
  }
}
