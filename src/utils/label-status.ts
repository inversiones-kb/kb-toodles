import type { BusinessBranch } from "../types/businessBranch.types";
import type { PurchaseOrder } from "../validations/purchase-order.validations";
import { orderLabels } from "./labels";

/** The stores with a label printer the app can reach. Colón is not asked for labels until it has one. */
const LABEL_STORES: BusinessBranch[] = ["la-fria"];
/** Orders finished before labels were followed stay finished: from the 30th of December 2026 in Caracas on. */
const SINCE = "2026-12-30T04:00:00.000Z";

type Data = Pick<PurchaseOrder, "lines" | "stages" | "adn_done" | "labels_printed">;

/** A store's part is not done until every product of it was sent to the printer at least once from the app. */
export function needsLabels(order: Data, b: BusinessBranch): boolean {
  const stage = order.stages?.[b];
  if (!LABEL_STORES.includes(b) || (stage !== "REVIEWED" && stage !== "LOADED")) return false;
  const loaded = order.adn_done?.[b]?.at;
  if (loaded && loaded < SINCE) return false;
  const { items, missing } = orderLabels(order.lines, b);
  const printed = order.labels_printed?.[b] ?? {};
  return missing.length > 0 || items.some((i) => !(i.code in printed));
}
