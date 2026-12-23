// The loop behind the attendance post's fingerprint pad: keeps asking the reader "whose finger is this?" and tells the screen what to show.
// Pure (everything it touches is passed in), so it is tested with fake readers; the real ones are in src/lib/reader.ts.
import type { Identified } from "@/lib/reader";

export type Candidate = { id: string; templates: string[] };
/** starting: first check. no-reader: nothing answers on the tablet. offline: the server's templates cannot be read. no-prints: this store has none yet. */
export type FingerState = "starting" | "no-reader" | "offline" | "no-prints" | "waiting" | "nomatch";

export const WAIT = { noReader: 3000, offline: 5000, noPrints: 5000, afterNoMatch: 1500, afterRejected: 1500, afterError: 2000, idle: 300, retryReady: 500 };
/** A reader that misses once or twice (a slow answer, a USB hiccup) is not "disconnected": it must miss this many times in a row to be shown so. */
export const READER_MISSES = 3;

export type FingerDeps = {
  ready: () => Promise<boolean>;
  /** The store's templates (kept in memory by the post), or null if they could not be downloaded yet. */
  templates: () => Promise<Candidate[] | null>;
  identify: (candidates: Candidate[]) => Promise<Identified>;
  onState: (s: FingerState) => void;
  /** A finger was recognized as this person: true if the post took it (the loop ends), false if the server refused it (the loop goes on). */
  /** true: accepted, the loop ends. "ignore": a finger that needs no answer (the person already on screen): keep listening, nothing to show. false: refused. */
  onFound: (id: string) => Promise<boolean | "ignore">;
  pause: (ms: number) => Promise<void>;
  cancelled: () => boolean;
};

export async function fingerLoop(d: FingerDeps) {
  d.onState("starting");
  let misses = 0;
  while (!d.cancelled()) {
    if (!(await d.ready())) {
      if (d.cancelled()) return;
      if (++misses >= READER_MISSES) d.onState("no-reader");
      await d.pause(misses >= READER_MISSES ? WAIT.noReader : WAIT.retryReady);
      continue;
    }
    // The post keeps the store's templates in memory (downloaded once, updated when someone enrolls), so asking is free: no polling.
    const list = await d.templates();
    if (d.cancelled()) return;
    if (!list) {
      d.onState("offline");
      await d.pause(WAIT.offline); // the download failed: try again
      continue;
    }
    if (!list.length) {
      d.onState("no-prints");
      await d.pause(WAIT.noPrints);
      continue;
    }
    d.onState("waiting");
    const found = await d.identify(list).catch(() => null);
    if (d.cancelled()) return;
    if (!found) {
      if (++misses >= READER_MISSES) d.onState("no-reader");
      await d.pause(misses >= READER_MISSES ? WAIT.afterError : WAIT.retryReady);
      continue;
    }
    misses = 0;
    if (found.id) {
      const answer = await d.onFound(found.id);
      if (answer === true) return;
      if (d.cancelled()) return;
      if (answer === "ignore") {
        await d.pause(WAIT.idle);
        continue;
      }
      d.onState("nomatch");
      await d.pause(WAIT.afterRejected);
    } else if (found.reason === "nomatch") {
      d.onState("nomatch");
      await d.pause(WAIT.afterNoMatch);
    } else await d.pause(WAIT.idle); // timeout: nobody came, ask again
  }
}

/** What the pad says in each state. `tone` picks the color on screen. */
export function fingerText(s: FingerState): { title: string; hint: string; tone: "ok" | "warn" | "muted" } {
  switch (s) {
    // "starting" looks like "waiting": the first answer of the reader comes in a blink, and a "Preparando…" in gray that is replaced at once reads as a flicker.
    // If the reader is not there, it says so after a few misses.
    case "starting":
    case "waiting":
      return { title: "Pon tu dedo en el lector", hint: "", tone: "ok" };
    case "nomatch":
      return { title: "No te reconocimos", hint: "Intenta otra vez.", tone: "warn" };
    case "no-reader":
      return { title: "El lector no está conectado", hint: "", tone: "muted" };
    case "offline":
      return { title: "Sin conexión con el servidor", hint: "Reintentando…", tone: "muted" };
    case "no-prints":
      return { title: "Aún no hay huellas registradas", hint: "", tone: "muted" };
  }
}
