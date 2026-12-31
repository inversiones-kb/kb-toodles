import { NextResponse } from "next/server";
import { receptionEmployee, sentOrders } from "@/lib/reception";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { autoRef, cleanName } from "@/utils/orders.utils";
import { labelStep } from "@/utils/label-status";
import { isCounted, sampleState, wantsPhoto, stageOf } from "@/utils/order-stage";

export const dynamic = "force-dynamic";

// POST /api/reception {branch, doc_number} — who they are and the orders on their way to this store.
// POST, not GET: the ID number never goes in a URL.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const me = await receptionEmployee(body.branch, body.doc_number);
  if (!me) return NextResponse.json({ success: false, message: "No encontramos esa cédula en esta tienda." }, { status: 404 });
  const b = body.branch as BusinessBranch;
  const orders = (await sentOrders(b)).map((o) => {
    const mine = o.lines.filter((l) => (l.qty[b] ?? 0) > 0);
    return {
      id: o.id,
      ref: o.ref,
      supplier: o.supplier,
      stage: stageOf(o, b),
      labels: labelStep(o, b),
      lines: mine.length,
      // The same words the admin sees on the order, from this store's lines.
      what: autoRef(mine),
      // A few product names, so an employee who does not know the supplier recognises the goods. Never amounts.
      items: [...new Set(mine.map((l) => cleanName(l.description)))].slice(0, 3),
      counted: mine.filter((l) => isCounted(l, b)).length,
      recount: mine.filter((l) => l.recount?.[b] && l.counted?.[b] !== undefined).length,
      added: mine.filter((l) => l.recount?.[b] && l.counted?.[b] === undefined).length,
      solved: mine.filter((l) => l.was?.[b]).length,
      rephoto: mine.filter((l) => wantsPhoto(l, b)).length,
      aside: mine.filter((l) => sampleState(l, b) === "asked").length,
    };
  });
  return NextResponse.json({ success: true, name: me.name, orders });
}
