import { NextResponse } from "next/server";
import { adnQuery } from "@/lib/adn";
import { CATALOG_SQL, ENTRIES_SQL } from "@/lib/adn-inventory-queries";
import { attachAliases } from "@/lib/product-aliases";
import { isAdminRequest } from "@/lib/require-admin";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import { buildInventory } from "@/utils/inventory.utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/inventory?branch=la-fria|colon — the branch's full live catalog, admins only.
export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  }
  const branch = new URL(request.url).searchParams.get("branch") as BusinessBranch;
  if (!BUSINESS_BRANCHES.includes(branch)) {
    return NextResponse.json({ success: false, message: "Sucursal inválida" }, { status: 400 });
  }
  try {
    const [catalog, entries] = await Promise.all([
      adnQuery(branch, CATALOG_SQL),
      adnQuery(branch, ENTRIES_SQL),
    ]);
    return NextResponse.json({ success: true, products: await attachAliases(branch, buildInventory(catalog, entries)) });
  } catch (error) {
    console.error("Inventory fetch failed", error);
    return NextResponse.json(
      { success: false, message: "El servidor de la sucursal no responde" },
      { status: 502 },
    );
  }
}
