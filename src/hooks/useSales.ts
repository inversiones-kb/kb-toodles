import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import type { SalesInfo } from "@/utils/stock-minimums";
import { useCallback, useEffect, useState } from "react";

type Sales = Record<string, SalesInfo>;
const cache = new Map<BusinessBranch, { sales: Sales; at: number }>();
const MAX_AGE_MS = 30 * 60 * 1000;

/**
 * Sale lines, units, days out of stock and last year's season per product code. The server keeps its
 * own 6-hour copy; `refresh` forces a recompute (about 40 s).
 */
export default function useSales(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; sales?: Sales; error?: string; loading: boolean }>({
    branch, sales: cache.get(branch)?.sales, loading: false,
  });

  const load = useCallback(
    async (force: boolean) => {
      setState((s) => ({ branch, sales: s.branch === branch ? s.sales : cache.get(branch)?.sales, loading: true }));
      try {
        const res = await authFetch(`/api/inventory/sales?branch=${branch}${force ? "&refresh=1" : ""}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudieron cargar las ventas");
        cache.set(branch, { sales: data.sales, at: Date.now() });
        setState((s) => (s.branch === branch ? { branch, sales: data.sales, loading: false } : s));
      } catch (e) {
        setState((s) => (s.branch === branch ? { ...s, error: e instanceof Error ? e.message : "Error de red", loading: false } : s));
      }
    },
    [branch],
  );

  useEffect(() => {
    const hit = cache.get(branch);
    if (hit && Date.now() - hit.at < MAX_AGE_MS) setState({ branch, sales: hit.sales, loading: false });
    else load(false);
  }, [branch, load]);

  const mine = state.branch === branch ? state : { branch, sales: undefined, error: undefined, loading: true };
  return { sales: mine.sales, error: mine.error, loading: mine.loading, refresh: () => load(true) };
}
