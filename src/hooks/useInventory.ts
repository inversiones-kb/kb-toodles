import { useCallback, useEffect, useState } from "react";
import { auth } from "@/firebaseConfig";
import { BusinessBranch } from "@/types/businessBranch.types";
import { InventoryProduct } from "@/utils/inventory.utils";

const MAX_AGE_MS = 5 * 60 * 1000;
type Snapshot = { products: InventoryProduct[]; at: number };
// Survives navigation and branch switching; a page reload fetches again.
const cache = new Map<BusinessBranch, Snapshot>();

const asking = new Map<BusinessBranch, Promise<Snapshot>>();
function fetchInventory(branch: BusinessBranch): Promise<Snapshot> {
  let request = asking.get(branch);
  if (!request) asking.set(branch, (request = download(branch).finally(() => asking.delete(branch))));
  return request;
}

async function download(branch: BusinessBranch): Promise<Snapshot> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`/api/inventory?branch=${branch}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudo cargar el inventario");
  const snapshot = { products: data.products, at: Date.now() };
  cache.set(branch, snapshot);
  return snapshot;
}

/** After writing a product to ADN: every screen opened from here on shows it, without loading the catalog again. */
export function patchInventory(branch: BusinessBranch, code: string, change: Partial<InventoryProduct>) {
  const snapshot = cache.get(branch);
  if (snapshot) cache.set(branch, { ...snapshot, products: snapshot.products.map((p) => (p.code === code ? { ...p, ...change } : p)) });
}

/** A product just created in ADN: searchable at once. */
export function addToInventory(branch: BusinessBranch, product: InventoryProduct) {
  const snapshot = cache.get(branch);
  if (snapshot && !snapshot.products.some((p) => p.code === product.code)) cache.set(branch, { ...snapshot, products: [...snapshot.products, product] });
}

export default function useInventory(branch: BusinessBranch) {
  const [state, setState] = useState<{
    branch: BusinessBranch;
    snapshot?: Snapshot;
    isLoading: boolean;
    error?: string;
  }>({ branch, snapshot: cache.get(branch), isLoading: false });

  const refresh = useCallback(async () => {
    setState({ branch, snapshot: cache.get(branch), isLoading: true });
    try {
      const snapshot = await fetchInventory(branch);
      // Ignore an answer for a branch the user already left.
      setState((s) => (s.branch === branch ? { branch, snapshot, isLoading: false } : s));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error de red";
      setState((s) => (s.branch === branch ? { ...s, isLoading: false, error: message } : s));
    }
  }, [branch]);

  useEffect(() => {
    const cached = cache.get(branch);
    if (cached && Date.now() - cached.at < MAX_AGE_MS) {
      setState({ branch, snapshot: cached, isLoading: false });
    } else {
      refresh();
    }
  }, [branch, refresh]);

  const current = state.branch === branch ? state : { snapshot: undefined, isLoading: true, error: undefined };
  return { ...current, refresh };
}
