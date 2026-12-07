/**
 * An exception to the minimum-stock rules for one product of one branch: leave it out of the
 * report ("no aplica", e.g. an accessory whose name matched a group) or give it its own minimum.
 * An exception always wins over any rule.
 */
export type StockOverride = {
  branch: string;
  code: string;
  /** Product name when it was saved, so a list of exceptions stays readable. */
  name: string;
  exclude?: boolean;
  min?: number;
  by: string;
  at: string;
};
