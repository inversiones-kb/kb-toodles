"use client";

import { IconFingerprint, IconFingerprintOff } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { identifyFinger, readerUp } from "@/lib/reader";
import { type Candidate, type FingerState, fingerLoop, fingerText } from "@/utils/finger-flow";

// The fingerprint pad of the attendance post: while it is active it waits for a finger and says what is happening. The loop itself
// (src/utils/finger-flow.ts) is tested; this only draws it. `onFound` gets the person's id and says whether the post took it.
type Props = {
  active: boolean;
  loadTemplates: () => Promise<Candidate[] | null>;
  onFound: (id: string) => Promise<boolean>;
};

const TONE = { ok: "text-primary", warn: "text-warning", muted: "text-soft-light" } as const;

export function FingerPad({ active, loadTemplates, onFound }: Props) {
  const [state, setState] = useState<FingerState>("starting");
  // The loop runs once per activation; it always calls the latest versions of these.
  const load = useRef(loadTemplates);
  const found = useRef(onFound);
  useEffect(() => {
    load.current = loadTemplates;
    found.current = onFound;
  });

  useEffect(() => {
    if (!active) return;
    let stop = false;
    fingerLoop({
      ready: readerUp,
      templates: () => load.current(),
      identify: identifyFinger,
      onState: (s) => !stop && setState(s),
      onFound: (id) => found.current(id),
      pause: (ms) => new Promise((r) => setTimeout(r, ms)),
      cancelled: () => stop,
    });
    return () => {
      stop = true;
    };
  }, [active]);

  const t = fingerText(state);
  const off = state === "no-reader" || state === "no-prints" || state === "offline";
  const Icon = off ? IconFingerprintOff : IconFingerprint;
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-4 rounded-2xl bg-layer-2 p-4">
      <span className={"relative flex size-16 shrink-0 items-center justify-center rounded-full bg-layer-3 " + TONE[t.tone]}>
        {state === "waiting" && <span className="absolute inset-0 animate-ping rounded-full bg-primary/20" />}
        <Icon size={36} className="relative" />
      </span>
      <div>
        <p className="text-lg font-medium">{t.title}</p>
        {t.hint && <p className="text-sm text-soft-light">{t.hint}</p>}
      </div>
    </div>
  );
}
