"use client";

import { useOrderStore } from "@/store/orderStore";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { cleanName } from "@/utils/orders.utils";
import { costsDiffer, findTwins, joinTwins } from "@/utils/twin-lines";
import type { PurchaseOrder } from "@/validations/purchase-order.validations";
import { Button } from "@heroui/react";
import { useEffect } from "react";

const money = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

/**
 * One product, one line: whichever screen gave a row its code, the two stores' lines are joined here. Only when their
 * costs differ is she asked which one holds.
 */
export default function TwinLines({ order }: { order: PurchaseOrder }) {
  const pairs = findTwins(order.lines);
  const auto = pairs.find((p) => !costsDiffer(p));
  useEffect(() => {
    if (auto) useOrderStore.getState().setLines(joinTwins(useOrderStore.getState().order!.lines, auto));
  }, [auto]);

  return pairs.filter(costsDiffer).map((p) => (
    <div key={p.drop.id} className="flex shrink-0 flex-col gap-2 rounded-2xl bg-orange-500/10 p-3 text-sm">
      <p>{cleanName(p.keep.links[p.branch]!.name)} está dos veces, con costos distintos. ¿Cuál vale?</p>
      <div className="grid grid-cols-2 gap-2">
        {[p.keep, p.drop].map((l) => (
          <Button key={l.id} variant="flat" onPress={() => useOrderStore.getState().setLines(joinTwins(useOrderStore.getState().order!.lines, p, l.cost!))}>
            ${money.format(l.cost!)} · {l.qty[p.branch] ? BUSINESS_BRANCH_MAP[p.branch].title : "la otra tienda"}
          </Button>
        ))}
      </div>
    </div>
  ));
}
