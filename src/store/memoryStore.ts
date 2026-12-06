import { authFetch } from "@/lib/auth-fetch";
import { BUSINESS_BRANCHES, BusinessBranch } from "@/types/businessBranch.types";
import type { ProductMemory } from "@/types/productMemory.types";
import { create } from "zustand";

// What the app remembers about products (see ProductMemory), loaded once per branch and kept
// fresh for a couple of minutes: it only changes when an order is sent.
const MAX_AGE_MS = 2 * 60 * 1000;

type State = {
  byBranch: Partial<Record<BusinessBranch, Record<string, ProductMemory>>>;
  loadedAt: Partial<Record<BusinessBranch, number>>;
  /** Loads both branches (skips the ones that are fresh). */
  load: (force?: boolean) => Promise<void>;
  /** Called after an order is sent, once the server has written its memory. */
  refreshSoon: () => void;
};

const pending: Partial<Record<BusinessBranch, Promise<void>>> = {};

export const useMemoryStore = create<State>((set, get) => ({
  byBranch: {},
  loadedAt: {},

  async load(force = false) {
    await Promise.all(
      BUSINESS_BRANCHES.map((b) => {
        const at = get().loadedAt[b];
        if (!force && at && Date.now() - at < MAX_AGE_MS) return;
        pending[b] ??= authFetch(`/api/memory?branch=${b}`)
          .then((r) => r.json())
          .then((data) => {
            if (data.success) {
              set((s) => ({ byBranch: { ...s.byBranch, [b]: data.memory }, loadedAt: { ...s.loadedAt, [b]: Date.now() } }));
            }
          })
          .catch(() => {
            // Memory is a convenience: without it the app just asks for the details again.
          })
          .finally(() => delete pending[b]);
        return pending[b];
      }),
    );
  },

  refreshSoon() {
    setTimeout(() => get().load(true), 1500);
  },
}));

/** Lookup against whatever is loaded now (for store actions and effects). */
export const memoryOf = (branch: BusinessBranch, code: string): ProductMemory | undefined =>
  useMemoryStore.getState().byBranch[branch]?.[code];
