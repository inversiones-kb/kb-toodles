import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { readSuggestions } from "@/lib/link-suggestions";
import { readLinks, removeLink, saveLinks } from "@/lib/product-links";
import { adminUidOf } from "@/lib/require-admin";

export type { ProductLink } from "@/lib/product-links";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/product-links — every product with its code per branch, plus the AI's suggestions, admins only.
export async function GET(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  // ?only=links skips the suggestions: the order screens only need the confirmed pairs.
  const only = new URL(request.url).searchParams.get("only") === "links";
  const [chunks, suggestions] = await Promise.all([readLinks(), only ? [] : readSuggestions()]);
  return NextResponse.json({ success: true, links: chunks.flat(), suggestions });
}

// POST /api/product-links {links: [{codes: {branch: code | null}}]} — adds or completes products (up to 5000 at once).
export async function POST(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const links: unknown[] = Array.isArray(body?.links) ? body.links : [];
  const valid = links.every((l) => {
    const codes = (l as { codes?: Record<string, unknown> })?.codes;
    return codes && typeof codes === "object" && Object.values(codes).every((c) => c === null || (typeof c === "string" && c)) && Object.keys(codes).length > 0;
  });
  if (!links.length || links.length > 5000 || !valid) {
    return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  }
  try {
    const saved = await saveLinks(links.map((l) => (l as { codes: Record<string, string | null> }).codes));
    return NextResponse.json({ success: true, saved });
  } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "No se pudo guardar" }, { status: 409 });
  }
}

// DELETE /api/product-links {colon: code} or {"la-fria": code} — undoes the decision about that product.
export async function DELETE(request: Request) {
  if (!(await adminUidOf(request)) || !adminDb) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const branch = body?.colon ? "colon" : "la-fria";
  const code: unknown = body?.[branch];
  if (typeof code !== "string" || !code) {
    return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  }
  const removed = await removeLink(branch, code);
  return NextResponse.json({ success: removed, message: removed ? undefined : "Ese enlace ya no existe" }, { status: removed ? 200 : 404 });
}
