import { createHmac } from "node:crypto";
import type { BusinessBranch } from "@/types/businessBranch.types";

const URLS: Record<BusinessBranch, string | undefined> = {
  "la-fria": process.env.CLIPPER_URL_LA_FRIA,
  colon: process.env.CLIPPER_URL_COLON,
};

/**
 * Rings the store's clipper so it asks the app what is pending right now. The ring carries nothing but its own
 * timestamp signed with CLIPS_API_KEY (the clipper checks it), so it can only make the clipper ask us. Best effort:
 * if the store is unreachable the clip stays pending and the clipper's own hourly pass picks it up.
 */
export async function ringClipper(branch: BusinessBranch): Promise<boolean> {
  const base = URLS[branch];
  const key = process.env.CLIPS_API_KEY;
  if (!base || !key) return false;
  const ts = String(Date.now());
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/run`, {
      method: "POST",
      headers: { "x-clips-ts": ts, "x-clips-sig": createHmac("sha256", key).update(ts).digest("hex") },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
