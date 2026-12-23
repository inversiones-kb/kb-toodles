// The enrollment at the attendance post: the person types their ID number, has no fingerprint yet, so the post takes it right there:
// three captures of one finger. No extra "confirm" placement: each capture is checked as it comes, by comparing templates (no finger):
//  - against everyone already registered: if it is someone else's finger, nothing is saved (duplicate);
//  - from the second one on, against the previous captures: they must be the same finger, or that capture is asked again.
// Pure: the reader and the server are passed in, so it is tested with fakes (the real ones are in src/lib/reader.ts and the page).
import type { Candidate } from "./finger-flow";

export const NEW_ID = "__new__";
export const ENROLL = { captures: 3, tries: 3, liftMs: 1200 };
/** What the person sees: one placement per capture. */
export const PLACEMENTS = ENROLL.captures;

export type EnrollState =
  /** `again`: this placement did not work (nobody came, or it is not the same finger as the earlier ones). */
  { kind: "capture"; n: number; of: number; again: boolean; mismatch: boolean } | { kind: "saving" };
/** saved. duplicate: this finger is already someone else's. no-reader / offline: nothing answers (the post goes on with the ID number). failed: nothing usable after the tries. error: the server refused to save. */
export type EnrollResult = "saved" | "duplicate" | "no-reader" | "offline" | "failed" | "error" | "cancelled";

export type EnrollDeps = {
  /** One capture's template, or "timeout" if nobody placed a finger; throws if the reader does not answer. */
  capture: () => Promise<string>;
  /** Whose template this is among the candidates, or null. Compares only: no finger is placed. Throws if the reader does not answer. */
  match: (template: string, candidates: Candidate[]) => Promise<string | null>;
  /** The store's templates (everyone who already has one), or null if the server cannot be reached. */
  others: () => Promise<Candidate[] | null>;
  save: (templates: string[]) => Promise<boolean>;
  onState: (s: EnrollState) => void;
  pause: (ms: number) => Promise<void>;
  cancelled: () => boolean;
};

export async function enrollFlow(d: EnrollDeps): Promise<EnrollResult> {
  const others = await d.others();
  if (!others) return "offline";
  const templates: string[] = [];
  for (let n = 1; n <= ENROLL.captures; n++) {
    let got: string | null = null;
    let mismatch = false;
    for (let t = 0; t < ENROLL.tries && !got; t++) {
      if (d.cancelled()) return "cancelled";
      d.onState({ kind: "capture", n, of: ENROLL.captures, again: t > 0, mismatch });
      const r = await d.capture().catch(() => null);
      if (r === null) return "no-reader";
      if (r === "timeout") {
        mismatch = false;
        continue;
      }
      const who = await d.match(r, templates.length ? [...others, { id: NEW_ID, templates }] : others).catch(() => "__error__");
      if (who === "__error__") return "no-reader";
      if (who && who !== NEW_ID) return "duplicate";
      if (!who && templates.length) {
        mismatch = true; // not the same finger as the earlier placements: this one does not count
        continue;
      }
      got = r;
    }
    if (!got) return "failed";
    templates.push(got);
    if (n < ENROLL.captures) await d.pause(ENROLL.liftMs); // time to lift the finger: the reader only takes a NEW one
  }
  if (d.cancelled()) return "cancelled";
  d.onState({ kind: "saving" });
  return (await d.save(templates)) ? "saved" : "error";
}

export function enrollText(s: EnrollState): { title: string; hint: string } {
  if (s.kind === "saving") return { title: "Guardando…", hint: "" };
  // The count goes first in the hint, so the title stays short and the whole thing fits one line on a small screen.
  const of = `${s.n} de ${s.of}`;
  if (s.mismatch) return { title: "Pon el mismo dedo", hint: `${of} · No era el mismo dedo de antes. Usa siempre el mismo.` };
  if (s.again) return { title: "Pon el mismo dedo", hint: `${of} · No llegó. Apóyalo firme y quieto.` };
  return { title: "Pon el dedo en el lector", hint: `${of} · ${s.n === 1 ? "Usa el dedo con el que vas a marcar siempre." : "Levántalo y vuélvelo a poner, el mismo dedo."}` };
}

export const enrollEnd: Record<Exclude<EnrollResult, "saved" | "cancelled">, string> = {
  duplicate: "Esa huella ya está registrada con otra persona. Habla con la administradora.",
  "no-reader": "El lector no responde. Puedes seguir con tu cédula.",
  offline: "No hay conexión con el servidor. Puedes seguir con tu cédula.",
  failed: "No pudimos registrar tu huella. Puedes seguir con tu cédula y pedir ayuda a la administradora.",
  error: "No se pudo guardar tu huella. Puedes seguir con tu cédula.",
};
