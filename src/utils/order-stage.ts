import { BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { OrderLine, OrderStatus, PurchaseOrder } from "@/validations/purchase-order.validations";

/**
 * Where each store's part of an order is. Goods reach, are counted at, checked for and are loaded into each store separately,
 * so the stages belong to the store; the order's status is just the one of its most behind store.
 *   SENT      on its way
 *   ARRIVED   in the warehouse (an employee said so), not counted yet or still counting
 *   COUNTED   the employee finished counting (with photos)
 *   REVIEWED  the admin checked it against the invoice ("rectificado")
 *   LOADED    the admin entered it into ADN
 */
export const STAGES = ["SENT", "ARRIVED", "COUNTED", "REVIEWED", "LOADED"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_TITLE: Record<Stage, string> = {
  SENT: "En camino",
  ARRIVED: "En el depósito",
  COUNTED: "Contado",
  REVIEWED: "Rectificado",
  LOADED: "Cargado en ADN",
};

type StageData = Pick<PurchaseOrder, "lines"> & Partial<Pick<PurchaseOrder, "arrival" | "reception" | "reviewed" | "adn_done">>;

const brings = (l: OrderLine, b: BusinessBranch) => (l.qty[b] ?? 0) > 0;

/** The stores an order brings goods to. */
export const storesOf = (lines: OrderLine[]): BusinessBranch[] => BUSINESS_BRANCHES.filter((b) => lines.some((l) => brings(l, b)));

/** Whether the warehouse may still change a line: finishing locks the count, a recount opens only the lines asked for. */
export const canCount = (reception: { done: boolean; redo?: string[] } | null | undefined, line: { id: string; recount: boolean }) =>
  line.recount || (reception?.redo?.length ? reception.redo.includes(line.id) : !reception?.done);

/** The admin asked for another photo and it has not arrived yet. */
export const wantsPhoto = (l: OrderLine, b: BusinessBranch) => l.rephoto?.[b] !== undefined && l.rephoto[b] === (l.photo_at?.[b] ?? "0");

/** The sample of one product: marked by the admin, then sent to the store together with the rest. */
export function sampleState(l: OrderLine, b: BusinessBranch): "none" | "chosen" | "asked" {
  if (!Number(l.set_aside?.[b] ?? 0)) return "none";
  return l.asked?.[b] ? "asked" : "chosen";
}

/** A line the store counted and nobody asked to count again. */
export const isCounted = (l: OrderLine, b: BusinessBranch) => l.counted?.[b] !== undefined && !l.recount?.[b];

export function stageOf(order: StageData, b: BusinessBranch): Stage {
  if (order.adn_done?.[b]) return "LOADED";
  if (order.reviewed?.[b]) return "REVIEWED";
  const mine = order.lines.filter((l) => brings(l, b));
  if (order.reception?.[b]?.done && mine.every((l) => isCounted(l, b))) return "COUNTED";
  if (order.arrival?.[b] || order.reception?.[b]) return "ARRIVED";
  return "SENT";
}

export const STAGE_STATUS: Record<Stage, OrderStatus> = { SENT: "SENT", ARRIVED: "ARRIVED", COUNTED: "COUNTED", REVIEWED: "RECTIFIED", LOADED: "LOADED" };

/** Status (of a sent order) and stage of each store, derived from what happened in each store. */
export function derive(order: StageData): { status: OrderStatus; stages: Partial<Record<BusinessBranch, Stage>> } {
  const stores = storesOf(order.lines);
  const stages = Object.fromEntries(stores.map((b) => [b, stageOf(order, b)])) as Partial<Record<BusinessBranch, Stage>>;
  const least = stores.reduce<Stage>((min, b) => (STAGES.indexOf(stages[b]!) < STAGES.indexOf(min) ? stages[b]! : min), "LOADED");
  return { status: stores.length ? STAGE_STATUS[least] : "SENT", stages };
}
