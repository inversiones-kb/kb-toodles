"use client";

import { Button } from "@heroui/react";
import { IconCheck, IconFingerprint, IconFingerprintOff } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { PadView } from "@/components/attendance/FingerPad";
import { captureTemplate, identifyFinger } from "@/lib/reader";
import { ENROLL, type EnrollResult, type EnrollState, enrollEnd, enrollFlow, enrollText } from "@/utils/finger-enroll";
import type { Candidate } from "@/utils/finger-flow";

// A person with no fingerprint yet registers it here, at the post: first they confirm who they are, then the flow in
// src/utils/finger-enroll.ts (tested) asks for the finger; this only draws it, with the same look as the waiting pad. `onDone` says how it ended.
type Props = {
  label: string;
  loadTemplates: () => Promise<Candidate[] | null>;
  save: (templates: string[]) => Promise<boolean>;
  onDone: (r: EnrollResult) => void;
};

export function FingerEnroll({ label, loadTemplates, save, onDone }: Props) {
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
      identify: identifyFinger,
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
        <PadView tone="ok" Icon={IconFingerprint} title={`¿Eres ${label}?`} hint="Todavía no tienes huella registrada. Te toma un minuto." />
        <div className="grid w-full max-w-md grid-cols-2 gap-3">
          <Button className="h-16 text-lg" variant="flat" onPress={() => onDone("cancelled")}>
            No soy yo
          </Button>
          <Button className="h-16 text-lg" color="primary" onPress={() => setSure(true)}>
            Sí, soy yo
          </Button>
        </div>
      </div>
    );

  if (end === "saved") return <PadView tone="ok" Icon={IconCheck} title="Listo, tu huella quedó registrada" />;

  if (end)
    return (
      <div className="flex flex-col items-center gap-10">
        <PadView tone="warn" Icon={IconFingerprintOff} title="No se pudo registrar" hint={enrollEnd[end as Exclude<EnrollResult, "saved" | "cancelled">]} />
        <Button className="h-16 w-full max-w-md text-lg" color="primary" onPress={() => onDone(end)}>
          Continuar
        </Button>
      </div>
    );

  const t = state ? enrollText(state) : { title: "Preparando…", hint: "" };
  // The captures, then the confirmation: four dots, filled as they go.
  const done = !state ? 0 : state.kind === "capture" ? state.n - 1 : ENROLL.captures;
  return (
    <PadView tone={state?.kind === "retry" ? "warn" : "ok"} wave={state?.kind === "capture" || state?.kind === "verify"} Icon={IconFingerprint} title={t.title} hint={t.hint}>
      <div className="flex gap-3">
        {Array.from({ length: ENROLL.captures + 1 }, (_, i) => (
          <span key={i} className={"size-4 rounded-full transition-colors " + (i < done ? "bg-primary" : "bg-layer-3")} />
        ))}
      </div>
    </PadView>
  );
}
