import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import type { SalesInfo } from "@/utils/stock-minimums";
import { useEffect, useState } from "react";

type Sales = Record<string, SalesInfo>;
type Snapshot = { sales: Sales; at: number };
const cache = new Map<BusinessBranch, { snapshot: Snapshot; loaded: number }>();
const MAX_AGE_MS = 30 * 60 * 1000;

/**
 * Sale lines, units, days out of stock and last year's season per product code, and when the server
 * computed them (it recomputes at night: see /api/jobs/sales-cache). Undefined while loading.
 */
export default function useSales(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; snapshot?: Snapshot; error?: string }>({ branch, snapshot: cache.get(branch)?.snapshot });

  useEffect(() => {
    const hit = cache.get(branch);
    if (hit && Date.now() - hit.loaded < MAX_AGE_MS) return setState({ branch, snapshot: hit.snapshot });
    let live = true;
    (async () => {
      try {
        const res = await authFetch(`/api/inventory/sales?branch=${branch}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudieron cargar las ventas");
        const snapshot = { sales: data.sales, at: data.at };
        cache.set(branch, { snapshot, loaded: Date.now() });
        if (live) setState({ branch, snapshot });
      } catch (e) {
        if (live) setState({ branch, error: e instanceof Error ? e.message : "Error de red" });
      }
    })();
    return () => {
      live = false;
    };
  }, [branch]);

  const mine = state.branch === branch ? state : { branch, snapshot: undefined, error: undefined };
  return { sales: mine.snapshot?.sales, at: mine.snapshot?.at, error: mine.error };
}
