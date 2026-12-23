"use client";

import { Button } from "@heroui/react";
import { IconCheck, IconFingerprint, IconFingerprintOff } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { PadView } from "@/components/attendance/FingerPad";
import { FingerProgress } from "@/components/attendance/FingerProgress";
import { captureTemplate, matchTemplate } from "@/lib/reader";
import { type EnrollResult, type EnrollState, enrollEnd, enrollFlow, enrollText, PLACEMENTS } from "@/utils/finger-enroll";
import type { Candidate } from "@/utils/finger-flow";

// A person with no fingerprint yet registers it here, at the post: first they confirm who they are, then the flow in
// src/utils/finger-enroll.ts (tested) asks for the finger; this only draws it, with the same look as the waiting pad. `onDone` says how it ended.
type Props = {
  label: string;
  /** Just registered at the post: the same question, but "No soy yo" goes back to correct the data. */
  fresh?: boolean;
  loadTemplates: () => Promise<Candidate[] | null>;
  save: (templates: string[]) => Promise<boolean>;
  onDone: (r: EnrollResult) => void;
};

export function FingerEnroll({ label, fresh, loadTemplates, save, onDone }: Props) {
  const [sure, setSure] = useState(false);
  const [state, setState] = useState<EnrollState | null>(null);
  const [end, setEnd] = useState<EnrollResult | null>(null);
  const latest = useRef({ loadTemplates, save, onDone });
  useEffect(() => {
    latest.current = { loadTemplates, save, onDone };
  });

  useEffect(() => {
    if (!sure) return;
    let stop = false;
    enrollFlow({
      // The reader answers 408 when nobody placed a finger; anything else means it is not working.
      capture: () => captureTemplate().catch((e) => (String(e).includes("408") ? "timeout" : Promise.reject(e))),
      match: matchTemplate,
      others: () => latest.current.loadTemplates(),
      save: (t) => latest.current.save(t),
      onState: (s) => !stop && setState(s),
      pause: (ms) => new Promise((r) => setTimeout(r, ms)),
      cancelled: () => stop,
    }).then((r) => {
      if (stop || r === "cancelled") return;
      setEnd(r);
      if (r === "saved") setTimeout(() => !stop && latest.current.onDone("saved"), 1600);
    });
    return () => {
      stop = true;
    };
  }, [sure]);

  if (!sure)
    return (
      <div className="flex flex-col items-center gap-10">
        <PadView tone="ok" Icon={IconFingerprint} title={`¿Eres ${label}?`} hint={fresh ? "Revisa que tu nombre esté bien. Ahora registramos tu huella." : "Todavía no tienes huella registrada. Te toma un minuto."} />
        <div className="grid w-full max-w-md grid-cols-2 gap-3">
          <Button className="h-20 text-xl" variant="flat" onPress={() => onDone("cancelled")}>
            No soy yo
          </Button>
          <Button className="h-20 text-xl" color="primary" onPress={() => setSure(true)}>
            {fresh ? "Sí, registrar huella" : "Sí, soy yo"}
          </Button>
        </div>
      </div>
    );

  // The fingerprint is complete before it says so: all three ridges stay drawn.
  if (end === "saved") return <PadView tone="ok" pulse={1} celebrate Icon={IconCheck} art={<FingerProgress done={PLACEMENTS} />} title="Listo, tu huella quedó registrada" />;

  if (end)
    return (
      <div className="flex flex-col items-center gap-10">
        <PadView tone="warn" Icon={IconFingerprintOff} title="No se pudo registrar" hint={fresh && end !== "duplicate" ? "No pudimos registrar tu huella. Pide ayuda a la administradora." : enrollEnd[end as Exclude<EnrollResult, "saved" | "cancelled">]} />
        <Button className="h-16 w-full max-w-md text-lg" color="primary" onPress={() => onDone(end)}>
          Continuar
        </Button>
      </div>
    );

  const t = state ? enrollText(state) : { title: "Preparando…", hint: "" };
  // One ridge of the fingerprint per placement done.
  const done = !state ? 0 : state.kind === "capture" ? state.n - 1 : PLACEMENTS;
  return <PadView tone={state?.kind === "capture" && state.mismatch ? "warn" : "ok"} wave={state?.kind === "capture"} pulse={done} Icon={IconFingerprint} art={<FingerProgress done={done} />} title={t.title} hint={t.hint} />;
}
