// The enrollment at the attendance post: the person types their ID number, has no fingerprint yet, so the post takes it right there:
// three captures of one finger, then a confirmation (like logging in with a new account): the finger is read again and must be recognized
// as the new one. The same confirmation catches a finger that is already registered under someone else. Pure: the reader and the server
// are passed in, so it is tested with fakes (the real ones are in src/lib/reader.ts and the page).
import type { Identified } from "@/lib/reader";
import type { Candidate } from "./finger-flow";

export const NEW_ID = "__new__";
export const ENROLL = { captures: 3, tries: 3, rounds: 2, liftMs: 1200 };

export type EnrollState =
  | { kind: "capture"; n: number; of: number; again: boolean }
  | { kind: "verify"; again: boolean }
  | { kind: "retry" }
  | { kind: "saving" };
/** saved. duplicate: this finger is already someone else's. no-reader / offline: nothing answers (the post goes on with the ID number). failed: nothing usable after the tries. error: the server refused to save. */
export type EnrollResult = "saved" | "duplicate" | "no-reader" | "offline" | "failed" | "error" | "cancelled";

export type EnrollDeps = {
  /** One capture's template, or "timeout" if nobody placed a finger; throws if the reader does not answer. */
  capture: () => Promise<string>;
  identify: (candidates: Candidate[]) => Promise<Identified>;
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
  for (let round = 0; round < ENROLL.rounds; round++) {
    const templates: string[] = [];
    for (let n = 1; n <= ENROLL.captures; n++) {
      let got: string | null = null;
      for (let t = 0; t < ENROLL.tries && !got; t++) {
        if (d.cancelled()) return "cancelled";
        d.onState({ kind: "capture", n, of: ENROLL.captures, again: t > 0 });
        const r = await d.capture().catch(() => null);
        if (r === null) return "no-reader";
        if (r !== "timeout") got = r;
      }
      if (!got) return "failed";
      templates.push(got);
      await d.pause(ENROLL.liftMs); // time to lift the finger: the reader only takes a NEW one
    }
    let badCaptures = false;
    for (let t = 0; t < ENROLL.tries && !badCaptures; t++) {
      if (d.cancelled()) return "cancelled";
      d.onState({ kind: "verify", again: t > 0 });
      const r = await d.identify([...others, { id: NEW_ID, templates }]).catch(() => null);
      if (!r) return "no-reader";
      if (r.id === NEW_ID) {
        d.onState({ kind: "saving" });
        return (await d.save(templates)) ? "saved" : "error";
      }
      if (r.id) return "duplicate";
      if (r.reason === "nomatch") badCaptures = true;
    }
    if (!badCaptures) return "failed"; // nobody placed a finger for the confirmation
    if (round < ENROLL.rounds - 1) {
      d.onState({ kind: "retry" });
      await d.pause(ENROLL.liftMs * 2);
    }
  }
  return "failed";
}

export function enrollText(s: EnrollState): { title: string; hint: string } {
  switch (s.kind) {
    case "capture":
      return s.again ? { title: `Pon el mismo dedo (${s.n} de ${s.of})`, hint: "No llegó. Apóyalo firme y quieto." } : { title: `Pon el dedo en el lector (${s.n} de ${s.of})`, hint: s.n === 1 ? "Usa el dedo con el que vas a marcar siempre." : "Levántalo y vuélvelo a poner, el mismo dedo." };
    case "verify":
      return { title: "Ahora pon el dedo una vez más", hint: s.again ? "No llegó. Apóyalo firme y quieto." : "Es para comprobar que quedó bien guardado." };
    case "retry":
      return { title: "No quedó bien", hint: "Vamos de nuevo, con calma." };
    case "saving":
      return { title: "Guardando…", hint: "" };
  }
}

export const enrollEnd: Record<Exclude<EnrollResult, "saved" | "cancelled">, string> = {
  duplicate: "Esa huella ya está registrada con otra persona. Habla con la administradora.",
  "no-reader": "El lector no responde. Puedes seguir con tu cédula.",
  offline: "No hay conexión con el servidor. Puedes seguir con tu cédula.",
  failed: "No pudimos registrar tu huella. Puedes seguir con tu cédula y pedir ayuda a la administradora.",
  error: "No se pudo guardar tu huella. Puedes seguir con tu cédula.",
};
