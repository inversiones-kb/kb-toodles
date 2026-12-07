import { authFetch } from "@/lib/auth-fetch";
import type { InTransit } from "@/app/api/orders/in-transit/route";
import { BusinessBranch } from "@/types/businessBranch.types";
import { useEffect, useState } from "react";

/** What orders still have pending in ADN for a branch, by product code. Undefined while loading, null if it can't be read. */
export default function useInTransit(branch: BusinessBranch) {
  const [state, setState] = useState<{ branch: BusinessBranch; items: Record<string, InTransit> | null } | null>(null);
  useEffect(() => {
    let live = true;
    authFetch(`/api/orders/in-transit?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => live && setState({ branch, items: d.success ? d.items : null }))
      .catch(() => live && setState({ branch, items: null }));
    return () => {
      live = false;
    };
  }, [branch]);
  return state?.branch === branch ? state.items : undefined;
}
