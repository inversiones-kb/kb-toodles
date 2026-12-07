// One-time load of the two-year weekly sales history of a branch from ADN (read-only on ADN, writes the
// app's Firestore `sales_history` + `sales_cache`). 13 queries of 8 weeks each; run off-peak.
//   npx tsx --env-file=.env.local scripts/sales-backfill.ts <la-fria|colon>
import { backfillSales } from "../src/lib/sales-cache";
import { BUSINESS_BRANCHES, type BusinessBranch } from "../src/types/businessBranch.types";

const branch = process.argv[2] as BusinessBranch;
if (!BUSINESS_BRANCHES.includes(branch)) throw new Error("usage: sales-backfill.ts <la-fria|colon>");
backfillSales(branch, console.log).then((r) => {
  console.log("listo", r);
  process.exit(0);
});
