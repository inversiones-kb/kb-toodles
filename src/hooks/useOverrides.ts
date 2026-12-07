import { authFetch } from "@/lib/auth-fetch";
import { BusinessBranch } from "@/types/businessBranch.types";
import type { StockOverride } from "@/types/stockOverride.types";
import { useCallback, useEffect, useState } from "react";

/** The branch's minimum-stock exceptions, with save/remove that update the list right away. */
export default function useOverrides(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; overrides: Record<string, StockOverride> }>({ branch, overrides: {} });

  useEffect(() => {
    let live = true;
    authFetch(`/api/stock-overrides?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => live && d.success && setState({ branch, overrides: d.overrides }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [branch]);

  const save = useCallback(
    async (code: string, name: string, change: { exclude: true } | { min: number }) => {
      const res = await authFetch("/api/stock-overrides", { method: "PUT", body: JSON.stringify({ branch, code, name, ...change }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudo guardar");
      setState((s) => ({ branch, overrides: { ...s.overrides, [code]: data.override } }));
    },
    [branch],
  );

  const remove = useCallback(
    async (code: string) => {
      const res = await authFetch(`/api/stock-overrides?branch=${branch}&code=${code}`, { method: "DELETE" });
      if (!res.ok) throw new Error("No se pudo quitar la excepción");
      setState((s) => {
        const { [code]: _gone, ...rest } = s.overrides;
        return { branch, overrides: rest };
      });
    },
    [branch],
  );

  return { overrides: state.branch === branch ? state.overrides : {}, save, remove };
}
