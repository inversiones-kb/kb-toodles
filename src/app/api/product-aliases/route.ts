import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/config/firebase-admin";
import { changeAliases, readAliases } from "@/lib/product-aliases";
import { isAdminRequest } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const body = z.object({ branch: z.enum(BUSINESS_BRANCHES), key: z.string().min(1).max(120), names: z.array(z.string().trim().min(2).max(60)).max(12) });

// GET /api/product-aliases?branch=&key= — the other names of one product, family or group.
export async function GET(request: Request) {
  if (!(await isAdminRequest(request)) || !adminDb) return fail("No autorizado", 401);
  const query = new URL(request.url).searchParams;
  const branch = query.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) return fail("Sucursal inválida", 400);
  return NextResponse.json({ success: true, names: (await readAliases(branch))[query.get("key") ?? ""] ?? [] });
}

// PUT /api/product-aliases {branch, key, names} — what she left as its other names.
export async function PUT(request: Request) {
  if (!(await isAdminRequest(request)) || !adminDb) return fail("No autorizado", 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Datos inválidos", 400);
  const { branch, key, names } = parsed.data;
  await changeAliases(branch, (all) => {
    all[key] = names;
  });
  return NextResponse.json({ success: true });
}
