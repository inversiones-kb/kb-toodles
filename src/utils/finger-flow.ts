// The loop behind the attendance post's fingerprint pad: keeps asking the reader "whose finger is this?" and tells the screen what to show.
// Pure (everything it touches is passed in), so it is tested with fake readers; the real ones are in src/lib/reader.ts.
import type { Identified } from "@/lib/reader";

export type Candidate = { id: string; templates: string[] };
/** starting: first check. no-reader: nothing answers on the tablet. offline: the server's templates cannot be read. no-prints: this store has none yet. */
export type FingerState = "starting" | "no-reader" | "offline" | "no-prints" | "waiting" | "nomatch";

export const WAIT = { noReader: 3000, offline: 5000, noPrints: 5000, afterNoMatch: 2500, afterRejected: 2500, afterError: 2000, idle: 300, templatesTtl: 60_000 };

export type FingerDeps = {
  ready: () => Promise<boolean>;
  /** The store's templates, or null if the server could not be reached. */
  templates: () => Promise<Candidate[] | null>;
  identify: (candidates: Candidate[]) => Promise<Identified>;
  onState: (s: FingerState) => void;
  /** A finger was recognized as this person: true if the post took it (the loop ends), false if the server refused it (the loop goes on). */
  onFound: (id: string) => Promise<boolean>;
  pause: (ms: number) => Promise<void>;
  cancelled: () => boolean;
  now?: () => number;
};

export async function fingerLoop(d: FingerDeps) {
  const now = d.now ?? Date.now;
  let cache: { list: Candidate[]; at: number } | null = null;
  d.onState("starting");
  while (!d.cancelled()) {
    if (!(await d.ready())) {
      if (d.cancelled()) return;
      d.onState("no-reader");
      await d.pause(WAIT.noReader);
      continue;
    }
    // One read of the templates per minute is enough: nobody enrolls while someone else is at the pad.
    if (!cache || now() - cache.at > WAIT.templatesTtl) {
      const list = await d.templates();
      if (d.cancelled()) return;
      cache = list ? { list, at: now() } : null;
    }
    if (!cache) {
      d.onState("offline");
      await d.pause(WAIT.offline);
      continue;
    }
    if (!cache.list.length) {
      d.onState("no-prints");
      cache = null; // look again soon: the administrator may be enrolling people right now
      await d.pause(WAIT.noPrints);
      continue;
    }
    d.onState("waiting");
    const found = await d.identify(cache.list).catch(() => null);
    if (d.cancelled()) return;
    if (!found) {
      d.onState("no-reader");
      await d.pause(WAIT.afterError);
      continue;
    }
    if (found.id) {
      if (await d.onFound(found.id)) return;
      if (d.cancelled()) return;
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
    case "waiting":
      return { title: "Pon tu dedo en el lector", hint: "O escribe tu cédula.", tone: "ok" };
    case "nomatch":
      return { title: "No te reconocimos", hint: "Intenta otra vez o escribe tu cédula.", tone: "warn" };
    case "no-reader":
      return { title: "El lector no está conectado", hint: "Escribe tu cédula.", tone: "muted" };
    case "offline":
      return { title: "Sin conexión con el servidor", hint: "Reintentando… puedes escribir tu cédula.", tone: "muted" };
    case "no-prints":
      return { title: "Aún no hay huellas registradas", hint: "Escribe tu cédula.", tone: "muted" };
    default:
      return { title: "Preparando el lector…", hint: "", tone: "muted" };
  }
}
