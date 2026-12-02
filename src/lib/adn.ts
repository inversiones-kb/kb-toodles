import { createHmac } from "node:crypto";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Runs one read-only SQL statement on a branch's ADN database through that
// branch's stock-server POST /query (agent/stock-server/query.go). The SQL
// lives in this repo; the agent only verifies the HMAC and executes it.
const BRANCH_URL_ENV: Record<BusinessBranch, string> = {
  "la-fria": "STOCK_URL_LA_FRIA",
  colon: "STOCK_URL_COLON",
};

export type AdnRow = Record<string, string | number | null>;

export async function adnQuery(
  branch: BusinessBranch,
  sql: string,
  params: (string | number)[] = [],
): Promise<AdnRow[]> {
  const baseUrl = process.env[BRANCH_URL_ENV[branch]];
  const signingSecret = process.env.QUERY_SIGNING_SECRET;
  if (!baseUrl || !signingSecret || !process.env.STOCK_API_KEY) {
    throw new Error(
      `Missing ${BRANCH_URL_ENV[branch]}, QUERY_SIGNING_SECRET or STOCK_API_KEY`,
    );
  }

  const ts = Math.floor(Date.now() / 1000);
  // The agent verifies these exact bytes, so sign the same string we send.
  const paramsJson = JSON.stringify(params);
  const sig = createHmac("sha256", signingSecret)
    .update(`${ts}\n${sql}\n${paramsJson}`)
    .digest("hex");

  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/query`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-ingest-key": process.env.STOCK_API_KEY,
    },
    // Hand-built so `params` stays byte-identical to what was signed.
    body: `{"sql":${JSON.stringify(sql)},"params":${paramsJson},"ts":${ts},"sig":"${sig}"}`,
    signal: AbortSignal.timeout(40_000),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(`ADN query on ${branch} failed (${res.status}): ${data?.message ?? "no body"}`);
  }
  return data.rows as AdnRow[];
}
