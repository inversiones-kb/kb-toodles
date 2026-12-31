import type { BusinessBranch } from "../types/businessBranch.types";
import type { PurchaseOrder } from "../validations/purchase-order.validations";
import { orderLabels } from "./labels";

/** The stores with a label printer the app can reach. */
const LABEL_STORES: BusinessBranch[] = ["la-fria", "colon"];
/** Orders finished before labels were followed stay finished: from the 30th of December 2026 in Caracas on. */
const SINCE = "2026-12-30T04:00:00.000Z";

type Data = Pick<PurchaseOrder, "lines" | "stages" | "adn_done" | "labels_printed" | "labels_stuck">;

/**
 * What a reviewed store's part still needs: "print" until every product was sent to the printer from the app,
 * then "stick" until an employee says the labels are on the goods.
 */
export function labelStep(order: Data, b: BusinessBranch): "print" | "stick" | null {
  const stage = order.stages?.[b];
  if (!LABEL_STORES.includes(b) || (stage !== "REVIEWED" && stage !== "LOADED") || order.labels_stuck?.[b]) return null;
  const loaded = order.adn_done?.[b]?.at;
  if (loaded && loaded < SINCE) return null;
  const { items, missing } = orderLabels(order.lines, b);
  const printed = order.labels_printed?.[b] ?? {};
  if (missing.length > 0 || items.some((i) => !(i.code in printed))) return "print";
  return items.length ? "stick" : null;
}

export const needsLabels = (order: Data, b: BusinessBranch) => labelStep(order, b) === "print";
