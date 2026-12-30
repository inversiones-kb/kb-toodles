import { useCallback, useEffect, useState } from "react";
import { auth } from "@/firebaseConfig";
import { BusinessBranch } from "@/types/businessBranch.types";
import { InventoryProduct } from "@/utils/inventory.utils";

const MAX_AGE_MS = 5 * 60 * 1000;
type Snapshot = { products: InventoryProduct[]; at: number };
// Survives navigation and branch switching; a page reload fetches again.
const cache = new Map<BusinessBranch, Snapshot>();

// Every mounted reader of a store: one refresh or change reaches all of them (a screen has several).
const listening = new Set<(branch: BusinessBranch) => void>();
function keep(branch: BusinessBranch, snapshot: Snapshot) {
  cache.set(branch, snapshot);
  listening.forEach((changed) => changed(branch));
}

const asking = new Map<BusinessBranch, Promise<Snapshot>>();
/** When the catalog on screen was asked for: an older request that answers later does not replace it. */
const asked = new Map<BusinessBranch, number>();
/** Changes written to ADN from here, so a catalog asked for before one of them does not bring the old value back. */
const written: { branch: BusinessBranch; code: string; change: Partial<InventoryProduct>; at: number }[] = [];
function fetchInventory(branch: BusinessBranch): Promise<Snapshot> {
  let request = asking.get(branch);
  if (!request) asking.set(branch, (request = download(branch).finally(() => asking.delete(branch))));
  return request;
}

async function download(branch: BusinessBranch): Promise<Snapshot> {
  const started = Date.now();
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`/api/inventory?branch=${branch}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.message ?? "No se pudo cargar el inventario");
  const late = written.filter((w) => w.branch === branch && w.at >= started);
  const products: InventoryProduct[] = late.length ? data.products.map((p: InventoryProduct) => late.reduce((now, w) => (w.code === now.code ? { ...now, ...w.change } : now), p)) : data.products;
  const snapshot = { products, at: Date.now() };
  if (started >= (asked.get(branch) ?? 0)) {
    asked.set(branch, started);
    keep(branch, snapshot);
  }
  return cache.get(branch) ?? snapshot;
}

/** After writing a product to ADN: every screen opened from here on shows it, without loading the catalog again. */
export function patchInventory(branch: BusinessBranch, code: string, change: Partial<InventoryProduct>) {
  written.push({ branch, code, change, at: Date.now() });
  const snapshot = cache.get(branch);
  if (snapshot) keep(branch, { ...snapshot, products: snapshot.products.map((p) => (p.code === code ? { ...p, ...change } : p)) });
}

/** A product just created in ADN: searchable at once, and then read again from ADN so it cannot go missing. */
export function addToInventory(branch: BusinessBranch, product: InventoryProduct) {
  const snapshot = cache.get(branch);
  if (snapshot && !snapshot.products.some((p) => p.code === product.code)) keep(branch, { ...snapshot, products: [...snapshot.products, product] });
  // Not one already on its way: it may have been asked for before the product existed.
  asking.delete(branch);
  fetchInventory(branch).catch(() => {});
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
    const changed = (b: BusinessBranch) => b === branch && setState((s) => (s.branch === branch ? { ...s, snapshot: cache.get(branch) } : s));
    listening.add(changed);
    return () => void listening.delete(changed);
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
