import { createHmac } from "node:crypto";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Runs one read-only SQL statement on a branch's ADN database through that
// branch's adn-agent POST /query (agent/query.go). The SQL
// lives in this repo; the agent only verifies the HMAC and executes it.
const BRANCH_URL_ENV: Record<BusinessBranch, string> = {
  "la-fria": "ADN_AGENT_URL_LA_FRIA",
  colon: "ADN_AGENT_URL_COLON",
};

export type AdnRow = Record<string, string | number | null>;

export async function adnQuery(
  branch: BusinessBranch,
  sql: string,
  params: (string | number)[] = [],
): Promise<AdnRow[]> {
  const baseUrl = process.env[BRANCH_URL_ENV[branch]];
  const signingSecret = process.env.ADN_AGENT_SIGNING_SECRET;
  if (!baseUrl || !signingSecret || !process.env.ADN_AGENT_API_KEY) {
    throw new Error(
      `Missing ${BRANCH_URL_ENV[branch]}, ADN_AGENT_SIGNING_SECRET or ADN_AGENT_API_KEY`,
    );
  }

  const ts = Math.floor(Date.now() / 1000);
  // The agent verifies these exact bytes, so sign the same string we send.
  const paramsJson = JSON.stringify(params);
  const sig = createHmac("sha256", signingSecret)
    .update(`${ts}\n${sql}\n${paramsJson}`)
    .digest("hex");

  const send = () =>
    fetch(`${baseUrl.replace(/\/$/, "")}/query`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-ingest-key": process.env.ADN_AGENT_API_KEY!,
      },
      // Hand-built so `params` stays byte-identical to what was signed.
      body: `{"sql":${JSON.stringify(sql)},"params":${paramsJson},"ts":${ts},"sig":"${sig}"}`,
      signal: AbortSignal.timeout(40_000),
      cache: "no-store",
    });
  // A read that never reached the agent (connect timeout, dropped link: fetch throws a TypeError) is tried once more; an answer, even an error, is never repeated.
  const res = await send().catch((e) => {
    if (!(e instanceof TypeError)) throw e;
    return send();
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(`ADN query on ${branch} failed (${res.status}): ${data?.message ?? "no body"}`);
  }
  return data.rows as AdnRow[];
}

// Writes go through the agent's POST /write (agent/write.go): one UPDATE/INSERT per call,
// signed, only while a window opened by adnArmWrites is open. mode "preview" runs it and
// rolls back so you can see the affected rows first.
async function signedPost(branch: BusinessBranch, path: string, scope: string, paramsJson: string, fields: string) {
  const baseUrl = process.env[BRANCH_URL_ENV[branch]];
  const signingSecret = process.env.ADN_AGENT_SIGNING_SECRET;
  if (!baseUrl || !signingSecret || !process.env.ADN_AGENT_API_KEY) {
    throw new Error(`Missing ${BRANCH_URL_ENV[branch]}, ADN_AGENT_SIGNING_SECRET or ADN_AGENT_API_KEY`);
  }
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", signingSecret).update(`${ts}\n${scope}\n${paramsJson}`).digest("hex");
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-ingest-key": process.env.ADN_AGENT_API_KEY },
    body: `{${fields},"ts":${ts},"sig":"${sig}"}`,
    signal: AbortSignal.timeout(40_000),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(`ADN ${path} on ${branch} failed (${res.status}): ${data?.message ?? "no body"}`);
  return data;
}

/** Opens the write window for `minutes` (1-60), or closes it with 0. Lives in the agent's memory only. */
export const adnArmWrites = (branch: BusinessBranch, minutes: number) =>
  signedPost(branch, "/write/arm", `arm|${minutes}`, "[]", `"minutes":${minutes}`) as Promise<{ armed: boolean; armed_until: string }>;

/** Several UPDATE/INSERT in one transaction (agent POST /write/batch): each must affect exactly `rows`, or nothing is kept. */
export const adnWriteBatch = (branch: BusinessBranch, statements: { sql: string; params: (string | number | null)[]; rows: number }[]) => {
  const json = JSON.stringify(statements);
  return signedPost(branch, "/write/batch", "batch", json, `"statements":${json}`);
};

export const adnWrite = (
  branch: BusinessBranch,
  sql: string,
  params: (string | number | null)[],
  opts: { mode: "preview" | "apply"; maxRows: number },
) => {
  const paramsJson = JSON.stringify(params);
  return signedPost(
    branch,
    "/write",
    `write|${opts.mode}|${opts.maxRows}|${sql}`,
    paramsJson,
    `"sql":${JSON.stringify(sql)},"params":${paramsJson},"mode":"${opts.mode}","max_rows":${opts.maxRows}`,
  ) as Promise<{ affected: number; last_insert_id: number }>;
};
