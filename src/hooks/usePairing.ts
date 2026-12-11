import useInventory from "@/hooks/useInventory";
import useProductLinks from "@/hooks/useProductLinks";
import type { Pairing } from "@/components/orders/QtyInput";
import { useMemoryStore } from "@/store/memoryStore";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import type { InventoryProduct } from "@/utils/inventory.utils";
import { isDecided, linkedTo } from "@/utils/link-index";
import { buildNameIndex, twinOf } from "@/utils/orders.utils";
import { useEffect, useMemo } from "react";

const NONE: InventoryProduct[] = [];

/**
 * What a product list needs to show and order the same product of the other branch: its stock,
 * and the twin (the confirmed link; if undecided, one remembered from a sent order, else identical name).
 */
export default function usePairing(branch: BusinessBranch, products: InventoryProduct[] | undefined): Pairing {
  const otherBranch = BUSINESS_BRANCHES.find((b) => b !== branch)!;
  const otherInv = useInventory(otherBranch);
  const otherProducts = otherInv.snapshot?.products;
  const memory = useMemoryStore((s) => s.byBranch);
  useEffect(() => {
    useMemoryStore.getState().load();
  }, []);
  const links = useProductLinks();

  return useMemo<Pairing>(() => {
    const confirmed = links ?? new Map();
    // Only undecided products are guessed by name.
    const ownIndex = buildNameIndex((products ?? NONE).filter((p) => !isDecided(confirmed, branch, p.code)));
    const otherIndex = buildNameIndex((otherProducts ?? NONE).filter((p) => !isDecided(confirmed, otherBranch, p.code)));
    const otherByCode = new Map((otherProducts ?? NONE).map((p) => [p.code, p]));
    return {
      other: otherBranch,
      products: otherProducts,
      loading: !otherProducts && !otherInv.error,
      otherByCode,
      memoryOf: (b, code) => memory[b]?.[code],
      twinFor: (p) => {
        const code = linkedTo(confirmed, branch, p.code, otherBranch);
        if (code !== undefined) return code ? (otherByCode.get(code) ?? null) : null;
        const known = memory[branch]?.[p.code]?.link;
        if (known && !isDecided(confirmed, otherBranch, known.code)) return otherByCode.get(known.code) ?? null;
        return twinOf(p, ownIndex, otherIndex);
      },
    };
  }, [products, otherProducts, otherInv.error, otherBranch, memory, branch, links]);
}
