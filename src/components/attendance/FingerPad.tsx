"use client";

import { IconFingerprint, IconFingerprintOff } from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { identifyFinger, readerUp } from "@/lib/reader";
import { type Candidate, type FingerState, fingerLoop, fingerText } from "@/utils/finger-flow";

// The fingerprint pad of the attendance post: while it is active it waits for a finger and says what is happening. The loop itself
// (src/utils/finger-flow.ts) is tested; this only draws it. `onFound` gets the person's id and says whether the post took it.
type Props = {
  active: boolean;
  loadTemplates: () => Promise<Candidate[] | null>;
  onFound: (id: string) => Promise<boolean>;
  /** Every state of the pad, so the page can offer the ID number when the finger cannot be used and enroll only when the reader works. */
  onState?: (s: FingerState) => void;
};

// The circle carries the state with its color: pink while it waits for the finger, amber when it did not recognize it, gray when it cannot work.
const TEXT = { ok: "text-primary", warn: "text-warning", muted: "text-soft-light" } as const;
const CIRCLE = { ok: "bg-primary/10 text-primary ring-primary/30", warn: "bg-warning/10 text-warning ring-warning/30", muted: "bg-layer-2 text-soft-light ring-soft-light/10" } as const;

export function FingerPad({ active, loadTemplates, onFound, onState }: Props) {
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
  useEffect(() => {
    onState?.(state);
  }, [state, onState]);
  return <PadView tone={t.tone} wave={state === "waiting"} Icon={Icon} title={t.title} hint={t.hint} />;
}

/** The look shared by every screen of the post's pad (waiting, enrolling, results): a circle that carries the state, rings behind it, fixed-height text. */
export function PadView({ tone, wave = false, Icon, title, hint, children }: { tone: keyof typeof CIRCLE; wave?: boolean; Icon: typeof IconFingerprint; title: string; hint?: string; children?: ReactNode }) {
  return (
    <div role="status" aria-live="polite" className={"relative flex flex-col items-center gap-8 text-center transition-colors " + TEXT[tone]}>
      {/* Rings that leave the circle, like the ridges of a fingerprint: barely there, and the color of the state. */}
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-32 size-[2200px] -translate-x-1/2 -translate-y-1/2 opacity-[0.22]"
        style={{ background: "repeating-radial-gradient(circle closest-side, transparent 0 26px, currentColor 26px 27px)", maskImage: "radial-gradient(circle closest-side, #000 12%, rgba(0,0,0,0.4) 24%, transparent 42%)", WebkitMaskImage: "radial-gradient(circle closest-side, #000 12%, rgba(0,0,0,0.4) 24%, transparent 42%)" }}
      />
      <span className={"relative flex size-64 shrink-0 items-center justify-center rounded-full ring-4 " + CIRCLE[tone]}>
        {wave && (
          <>
            <span className="absolute inset-0 rounded-full bg-primary/20" style={{ animation: "fp-wave 3s ease-out infinite" }} />
            <span className="absolute -inset-6 rounded-full ring-1 ring-primary/15" />
          </>
        )}
        <Icon size={120} stroke={1.25} className="relative" />
      </span>
      {/* Fixed height: a hint appearing or going away must never move the circle. */}
      <div className="relative flex min-h-24 flex-col gap-2 text-light">
        <p className="text-4xl font-semibold">{title}</p>
        {hint && <p className="text-xl text-soft-light">{hint}</p>}
      </div>
      {children && <div className="relative">{children}</div>}
    </div>
  );
}
