import { BusinessBranch } from "./businessBranch.types";

/** What was true the last time this product went out in a sent order. */
export type MemoryLast = {
  qty: number;
  cost: number | null;
  pieces_per_unit: number | null;
  supplier: string | null;
  at: string;
};

/**
 * What the app remembers about one product of one branch, so an order never asks twice for
 * what hardly changes (unit, pieces per bundle, the name the supplier knows it by, its block)
 * and can suggest what does change (last cost, supplier, quantity). Written when an order is sent.
 */
export type ProductMemory = {
  branch: BusinessBranch;
  code: string;
  /** The same product in the other branch, when it was linked by hand (or confirmed by sending). */
  link?: { code: string; name: string };
  unit?: string;
  pieces_per_unit?: number;
  description?: string;
  group?: string;
  last?: MemoryLast;
  /** Per supplier (normalized name): the same product costs and packs differently from each. */
  by_supplier?: Record<string, { cost: number | null; pieces_per_unit: number | null; supplier: string; at: string }>;
};
