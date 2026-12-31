import { createHmac } from "node:crypto";
import type { BusinessBranch } from "@/types/businessBranch.types";

/** Where each store runs adn-printer: La Fría on the depot computer, Colón on its ADN server (port 10000). */
const URLS: Partial<Record<BusinessBranch, string | undefined>> = { "la-fria": process.env.PRINT_URL_LA_FRIA, colon: process.env.PRINT_URL_COLON };

/** Sends the printer's own commands to the store's computer, signed: it prints them as they are. No queue: it answers now. */
export async function printRaw(branch: BusinessBranch, zpl: string): Promise<"ok" | "unset" | "unreachable"> {
  const base = URLS[branch];
  const key = process.env.PRINT_API_KEY;
  if (!base || !key) return "unset";
  const ts = String(Date.now());
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/print`, {
      method: "POST",
      headers: { "x-print-ts": ts, "x-print-sig": createHmac("sha256", key).update(`${ts}\n${zpl}`).digest("hex") },
      body: zpl,
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) console.error("Printer refused", res.status, await res.text());
    return res.ok ? "ok" : "unreachable";
  } catch (error) {
    console.error("Printer unreachable", error);
    return "unreachable";
  }
}

/** Whether the store's computer answers now. It says nothing about paper or the printer's own switch. */
export async function printerUp(branch: BusinessBranch) {
  const base = URLS[branch];
  if (!base) return false;
  try {
    return (await fetch(`${base.replace(/\/$/, "")}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}
