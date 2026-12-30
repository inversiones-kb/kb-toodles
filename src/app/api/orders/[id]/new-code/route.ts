import { NextResponse } from "next/server";
import { z } from "zod";
import { adnQuery } from "@/lib/adn";
import { createProduct, ProductError } from "@/lib/adn-product";
import { adminUidOf } from "@/lib/require-admin";
import { reserveCode, reservedCodes } from "@/lib/reserved-codes";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { CREATES_IN_ADN, nextCode } from "@/utils/new-products";

const bodySchema = z.object({ branch: z.enum(BUSINESS_BRANCHES), line_id: z.string().max(60), dept: z.string().regex(/^\d{2}$/), name: z.string().trim().min(1).max(200), price: z.number().positive().max(100_000_000).optional() });
export const maxDuration = 60;
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

/** The code the next product of a department would get: every code ADN ever had (inactive included) and the ones held in the app. */
async function freeCode(branch: BusinessBranch, dept: string) {
  const used = (await adnQuery(branch, "SELECT PDT_CODIGO c FROM adn_productos WHERE PDT_CODIGO LIKE ?", [`${dept}%`])).map((r) => String(r.c));
  return nextCode(dept, used, await reservedCodes(branch, dept));
}

// GET /api/orders/:id/new-code?branch= — that code for every department, in one go. Only shows them: nothing is taken.
export async function GET(request: Request) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = bodySchema.pick({ branch: true }).safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch } = parsed.data;
  try {
    const [highest, held] = await Promise.all([
      adnQuery(branch, "SELECT MAX(PDT_CODIGO) c FROM adn_productos WHERE PDT_CODIGO REGEXP '^[0-9]{6}$' GROUP BY LEFT(PDT_CODIGO, 2)"),
      reservedCodes(branch),
    ]);
    const used = highest.map((r) => String(r.c));
    const codes = Object.fromEntries(used.map((c) => [c.slice(0, 2), nextCode(c.slice(0, 2), used, held)]));
    return NextResponse.json({ success: true, codes });
  } catch {
    return fail("No se pudo consultar ADN", 502);
  }
}

// POST /api/orders/:id/new-code — a product of this order that is not in ADN yet: it is created there with the next free
// code of its department (CREATES_IN_ADN), or in the other stores its code is only held for it.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminUidOf(request))) return fail("No autorizado", 401);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, line_id, dept, name, price } = parsed.data;
  const holder = `${(await params).id}_${line_id}_${branch}`;
  try {
    if (CREATES_IN_ADN.includes(branch)) {
      if (!price) return fail("Falta el precio de venta", 400);
      return NextResponse.json({ success: true, ...(await createProduct(branch, dept, name, price, holder)) });
    }
    const code = await freeCode(branch, dept);
    if (!code) return fail("Ese departamento no tiene códigos libres", 409);
    if (!(await reserveCode(branch, code, name, holder))) return fail("Otro producto tomó ese código, intenta de nuevo", 409);
    return NextResponse.json({ success: true, code, name });
  } catch (e) {
    if (e instanceof ProductError) return fail(e.message, 409);
    console.error("New product failed", branch, e);
    return fail("ADN no respondió. Revisa si el producto quedó creado antes de repetir.", 502);
  }
}
