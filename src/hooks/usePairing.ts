import useInventory from "@/hooks/useInventory";
import type { Pairing } from "@/components/orders/QtyInput";
import { useMemoryStore } from "@/store/memoryStore";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { buildNameIndex, twinOf } from "@/utils/orders.utils";
import { useEffect, useMemo } from "react";

const NONE: InventoryProduct[] = [];

/**
 * What a product list needs to show and order the same product of the other branch: its stock,
 * and the twin (a link remembered from a sent order first, else identical name).
 */
export default function usePairing(branch: BusinessBranch, products: InventoryProduct[] | undefined): Pairing {
  const otherBranch = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const otherInv = useInventory(otherBranch);
  const otherProducts = otherInv.snapshot?.products;
  const memory = useMemoryStore((s) => s.byBranch);
  useEffect(() => {
    useMemoryStore.getState().load();
  }, []);

  return useMemo<Pairing>(() => {
    const ownIndex = buildNameIndex(products ?? NONE);
    const otherIndex = buildNameIndex(otherProducts ?? NONE);
    const otherByCode = new Map((otherProducts ?? NONE).map((p) => [p.code, p]));
    return {
      other: otherBranch,
      products: otherProducts,
      loading: !otherProducts && !otherInv.error,
      otherByCode,
      memoryOf: (b, code) => memory[b]?.[code],
      twinFor: (p) => {
        const known = memory[branch]?.[p.code]?.link;
        if (known) return otherByCode.get(known.code) ?? null;
        return twinOf(p, ownIndex, otherIndex);
      },
    };
  }, [products, otherProducts, otherInv.error, otherBranch, memory, branch]);
}
