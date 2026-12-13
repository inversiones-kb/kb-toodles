import { NextResponse } from "next/server";
import { adminDb } from "@/config/firebase-admin";
import { readDepartment, saveDepartment } from "@/lib/product-families";
import { adminUidOf } from "@/lib/require-admin";
import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";

export const dynamic = "force-dynamic";

const scope = (url: URL) => {
  const branch = BUSINESS_BRANCHES.find((b) => b === url.searchParams.get("branch"));
  const dept = url.searchParams.get("dept") ?? "";
  return branch && /^\d\d$/.test(dept) ? { branch, dept } : null;
};
const text = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

// GET /api/product-families?branch=&dept=01 — the families and where each product sits (admins).
export async function GET(request: Request) {
  const s = scope(new URL(request.url));
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  if (!s) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });
  return NextResponse.json({ success: true, ...(await readDepartment(s.branch, s.dept)) });
}

// PUT ?branch=&dept= {moves: [{code, family, group?}], confirm: [family]} — what a person decides is saved as confirmed ("ok"):
// moving a product to a family (new names create the family) and confirming every product a family has now.
export async function PUT(request: Request) {
  const s = scope(new URL(request.url));
  if (!(await adminUidOf(request)) || !adminDb) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const moves: { code?: unknown; family?: unknown; group?: unknown }[] = Array.isArray(body?.moves) ? body.moves : [];
  const confirm: unknown[] = Array.isArray(body?.confirm) ? body.confirm : [];
  const regroup: { family?: unknown; group?: unknown }[] = Array.isArray(body?.regroup) ? body.regroup : [];
  const merge: { from?: unknown; into?: unknown }[] = Array.isArray(body?.merge) ? body.merge : [];
  if (!s || moves.length > 500 || confirm.length > 100 || regroup.length > 100 || merge.length > 100) return NextResponse.json({ success: false, message: "Datos inválidos" }, { status: 400 });

  const d = await readDepartment(s.branch, s.dept);
  const byName = new Map(d.families.map((f) => [f.name.toLowerCase(), f]));
  const items = new Map(d.items.map((e) => [e.c, e]));

  for (const m of moves) {
    const code = text(m.code, 20);
    const name = text(m.family);
    if (!code || !name) continue;
    const family = byName.get(name.toLowerCase()) ?? { name, group: text(m.group) || name };
    if (!byName.has(name.toLowerCase())) {
      byName.set(name.toLowerCase(), family);
      d.families.push(family);
    }
    family.ok = true;
    items.set(code, { c: code, f: family.name, s: "ok" });
  }
  // A family is joined into another: all its products move there (confirmed) and the emptied family goes away.
  for (const m of merge) {
    const from = byName.get(text(m.from).toLowerCase());
    const into = byName.get(text(m.into).toLowerCase());
    if (!from || !into || from === into) continue;
    for (const e of items.values()) if (e.f === from.name) { e.f = into.name; e.s = "ok"; }
    into.ok = true;
  }
  // A whole family goes to another group; a person decided it, so the AI keeps it there.
  for (const r of regroup) {
    const family = byName.get(text(r.family).toLowerCase());
    const group = text(r.group);
    if (family && group) {
      family.group = group;
      family.ok = true;
    }
  }
  for (const raw of confirm) {
    const family = byName.get(text(raw).toLowerCase());
    if (!family) continue;
    family.ok = true;
    for (const e of items.values()) if (e.f === family.name && e.s === "ai") e.s = "ok";
  }
  // A family left without products is dropped: a half-typed name that was created by mistake leaves nothing behind.
  const used = new Set([...items.values()].map((e) => e.f));
  d.families = d.families.filter((f) => used.has(f.name));
  await saveDepartment(s.branch, s.dept, { families: d.families, items: [...items.values()] });
  return NextResponse.json({ success: true });
}
