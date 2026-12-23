"use client";

import { IconFingerprint, IconFingerprintOff } from "@tabler/icons-react";
import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { feel } from "@/lib/haptic";
import { identifyFinger, readerUp } from "@/lib/reader";
import { type Candidate, type FingerState, fingerLoop, fingerText } from "@/utils/finger-flow";

// The fingerprint pad of the attendance post: while it is active it waits for a finger and says what is happening. The loop itself
// (src/utils/finger-flow.ts) is tested; this only draws it. `onFound` gets the person's id and says whether the post took it.
type Props = {
  active: boolean;
  loadTemplates: () => Promise<Candidate[] | null>;
  onFound: (id: string) => Promise<boolean | "ignore">;
  /** Every state of the pad, so the page can offer the ID number when the finger cannot be used and enroll only when the reader works. */
  /** A message for the person (first sentence = title, the rest = hint): it takes the place of the pad's own text, in the amber of a warning, so it is read where the eyes already are and nothing moves. */
  notice?: string | null;
  onState?: (s: FingerState) => void;
  /** Smaller, to leave room for the keypad. */
  compact?: boolean;
};

// The circle carries the state with its color: pink while it waits for the finger, amber when it did not recognize it, gray when it cannot work.
const TEXT = { ok: "text-primary", warn: "text-warning", muted: "text-soft-light" } as const;
// The disc is solid (the page's own color) with the tone's tint on top: a see-through disc would show the rings of the background through it.
const TINT = "bg-background bg-[image:linear-gradient(color-mix(in_srgb,currentColor_10%,transparent),color-mix(in_srgb,currentColor_10%,transparent))]";
const CIRCLE = { ok: TINT + " text-primary ring-primary/30", warn: TINT + " text-warning ring-warning/30", muted: "bg-layer-2 text-soft-light ring-soft-light/10" } as const;

/**
 * The reader's loop as a hook: it listens while `active`, restarts when `restartOn` changes, and answers with the state and a counter that
 * goes up each time a finger was read (the circle bounces, the tablet buzzes). Used by the pad on the main screen and, without any pad,
 * to watch for another finger while someone's own screen is open.
 */
export function useFingerLoop({ active, restartOn, loadTemplates, onFound, onState }: { active: boolean; restartOn?: string; loadTemplates: () => Promise<Candidate[] | null>; onFound: (id: string) => Promise<boolean | "ignore">; onState?: (s: FingerState) => void }) {
  const [state, setState] = useState<FingerState>("starting");
  const [pulse, setPulse] = useState(0);
  // The loop runs once per activation; it always calls the latest versions of these.
  const load = useRef(loadTemplates);
  const found = useRef(onFound);
  const report = useRef(onState);
  useEffect(() => {
    load.current = loadTemplates;
    found.current = onFound;
    report.current = onState;
  });

  useEffect(() => {
    if (!active) return;
    let stop = false;
    fingerLoop({
      ready: readerUp,
      templates: () => load.current(),
      identify: identifyFinger,
      onState: (s) => {
        if (stop) return;
        setState(s);
        report.current?.(s);
        if (s === "nomatch") setPulse((n) => n + 1); // a finger was read and is nobody's
      },
      onFound: (id) => {
        setPulse((n) => n + 1); // a finger was read and is somebody's
        return found.current(id);
      },
      pause: (ms) => new Promise((r) => setTimeout(r, ms)),
      cancelled: () => stop,
    });
    return () => {
      stop = true;
    };
  }, [active, restartOn]);
  return { state, pulse };
}

export function FingerPad({ active, loadTemplates, onFound, onState, compact, notice }: Props) {
  const { state, pulse } = useFingerLoop({ active, loadTemplates, onFound, onState });
  const t = fingerText(state);
  const off = state === "no-reader" || state === "no-prints" || state === "offline";
  const Icon = off ? IconFingerprintOff : IconFingerprint;
  const [noticeTitle, ...noticeHint] = notice ? notice.split(/(?<=[.!?])\s+/) : [];
  if (noticeTitle) return <PadView tone="warn" compact={compact} pulse={pulse} Icon={Icon} title={noticeTitle} hint={noticeHint.join(" ")} />;
  return <PadView tone={t.tone} wave={state === "waiting"} compact={compact} pulse={pulse} Icon={Icon} title={t.title} hint={t.hint} />;
}

/** The look shared by every screen of the post's pad (waiting, enrolling, results): a circle that carries the state, rings behind it, fixed-height text. */
export function PadView({ tone, wave = false, compact = false, pulse = 0, celebrate = false, Icon, art, title, hint, children }: { tone: keyof typeof CIRCLE; wave?: boolean; compact?: boolean; /** Goes up by one each time the reader reads a finger: the circle answers with a bounce. */ pulse?: number; /** The pulse is for something saved: the longer chime. */ celebrate?: boolean; Icon: typeof IconFingerprint; art?: ReactNode; title: string; hint?: string; children?: ReactNode }) {
  // The answer of the circle to a finger: a quick swell and settle, so the person knows the reader felt it, whatever comes next.
  const bounce = useAnimationControls();
  useEffect(() => {
    if (pulse === 0) return;
    feel(tone === "warn" ? "warn" : celebrate ? "done" : "ok");
    bounce.start({ scale: [1, 1.12, 0.97, 1.03, 1], transition: { duration: 0.55, ease: "easeOut" } });
  }, [pulse, bounce]);
  return (
    <div role="status" aria-live="polite" className={"relative flex flex-col items-center text-center transition-all duration-500 " + (compact ? "gap-4 xs:gap-5 " : "gap-6 xs:gap-8 ") + TEXT[tone]}>
      {/* Rings that leave the circle (their centre is the circle's: half of its height, so it follows the circle's own sizes), like the ridges of a fingerprint: barely there, and the color of the state. The fade is a share of the box, so on a phone the box is half as big: the rings still die out before the edge of the screen. Gray ones are fainter than the colored ones (light gray reads brighter). */}
      <span
        aria-hidden
        className={"pointer-events-none absolute left-1/2 size-[1100px] transition-all xs:size-[2200px] duration-500 " + (compact ? "top-14 xs:top-20" : "top-[88px] xs:top-32") + " -translate-x-1/2 -translate-y-1/2 " + (tone === "muted" ? "opacity-[0.18]" : "opacity-[0.28]")}
        style={{ background: "repeating-radial-gradient(circle closest-side, transparent 0 26px, currentColor 26px 27px)", maskImage: "radial-gradient(circle closest-side, #000 12%, rgba(0,0,0,0.4) 24%, transparent 42%)", WebkitMaskImage: "radial-gradient(circle closest-side, #000 12%, rgba(0,0,0,0.4) 24%, transparent 42%)" }}
      />
      <motion.span animate={bounce} className={"relative flex shrink-0 items-center justify-center rounded-full ring-4 transition-[width,height,background-color,color,box-shadow] duration-500 " + (compact ? "size-28 xs:size-40 " : "size-44 xs:size-64 ") + CIRCLE[tone]}>
        {wave && <span className="absolute inset-0 rounded-full bg-primary/20" style={{ animation: "fp-wave 3s ease-out infinite" }} />}
        {art ?? <Icon stroke={1.25} className={"relative " + (compact ? "size-[72px] xs:size-[104px]" : "size-28 xs:size-40")} />}
      </motion.span>
      {/* Fixed height: a hint appearing or going away must never move the circle. */}
      <div className={"relative w-full max-w-xl text-balance break-words text-light " + (compact ? "min-h-16" : "min-h-24")}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={title + (hint ?? "")} className="flex flex-col gap-2" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            <p className={compact ? "text-xl font-medium xs:text-2xl" : "text-3xl font-semibold xs:text-4xl"}>{title}</p>
            {hint && <p className={compact ? "text-base text-soft-light xs:text-lg" : "text-lg text-soft-light xs:text-xl"}>{hint}</p>}
          </motion.div>
        </AnimatePresence>
      </div>
      {children && <div className="relative">{children}</div>}
    </div>
  );
}
