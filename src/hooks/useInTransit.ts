import { authFetch } from "@/lib/auth-fetch";
import type { InTransit } from "@/app/api/orders/in-transit/route";
import { BusinessBranch } from "@/types/businessBranch.types";
import { useEffect, useState } from "react";

/** What sent orders still have on the way for a branch, by product code (empty if it can't be read). */
export default function useInTransit(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; items: Record<string, InTransit> } | null>(null);
  useEffect(() => {
    let live = true;
    authFetch(`/api/orders/in-transit?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => live && d.success && setState({ branch, items: d.items }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [branch]);
  return state?.branch === branch ? state.items : undefined;
}
