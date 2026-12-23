// The fingerprint reader's own program on the store's computer (listens only on 127.0.0.1). The page never touches the USB device: it
// asks this program. The contract is the same for any reader model; see docs/plan-nomina.md, "Contrato del lector".
const BASE = "http://127.0.0.1:8099";

async function call<T>(path: string, body?: object, timeoutMs = 12_000): Promise<T> {
  const res = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`reader ${res.status}`);
  return res.json() as Promise<T>;
}

/** Is the reader's program running with a reader connected? */
export const readerUp = () => call<{ ok: boolean }>("/health", undefined, 2000).then((r) => r.ok, () => false);

/** One capture (the person places a finger): its template. */
export const captureTemplate = () => call<{ template: string }>("/enroll", {}).then((r) => r.template);

export type Identified = { id: string | null; /** Without an id: "timeout" (nobody placed a finger) or "nomatch" (a finger that is none of the candidates). */ reason?: "timeout" | "nomatch" };

/** Waits for a finger and says whose it is among the candidates. */
export const identifyFinger = (candidates: { id: string; templates: string[] }[]) => call<Identified>("/identify", { candidates });

/** Compares a template already taken against the candidates (no finger is placed): who it is, or null. */
export const matchTemplate = (template: string, candidates: { id: string; templates: string[] }[]) => call<{ id: string | null }>("/match", { template, candidates }).then((r) => r.id);
