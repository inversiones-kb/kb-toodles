import { auth } from "@/firebaseConfig";
import { BusinessBranch } from "@/types/businessBranch.types";
import type { SalesInfo } from "@/utils/stock-minimums";
import { useEffect, useState } from "react";

type Sales = Record<string, SalesInfo>;
const cache = new Map<BusinessBranch, { sales: Sales; at: number }>();
const MAX_AGE_MS = 30 * 60 * 1000;

/** Sale lines and units per product code over the last 6 months; undefined while loading or if it failed. */
export default function useSales(branch: BusinessBranch, reloadKey?: unknown) {
  const [state, setState] = useState<{ branch: BusinessBranch; sales?: Sales; error?: string }>({ branch, sales: cache.get(branch)?.sales });
  useEffect(() => {
    const hit = cache.get(branch);
    if (hit && Date.now() - hit.at < MAX_AGE_MS) return setState({ branch, sales: hit.sales });
    let live = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const res = await fetch(`/api/inventory/sales?branch=${branch}`, { headers: { authorization: `Bearer ${token}` } });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudieron cargar las ventas");
        cache.set(branch, { sales: data.sales, at: Date.now() });
        if (live) setState({ branch, sales: data.sales });
      } catch (e) {
        if (live) setState({ branch, error: e instanceof Error ? e.message : "Error de red" });
      }
    })();
    return () => {
      live = false;
    };
  }, [branch, reloadKey]);
  return state.branch === branch ? state : { branch, sales: undefined, error: undefined };
}
