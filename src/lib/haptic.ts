// The answer to a finger that is felt and heard, on the station's Android app (it exposes `window.Haptics`); in a browser there is nothing.
// "ok": one short high beep, one tap. "warn": two low beeps, two quick taps. "done": a rising three-note chime, a longer tap (something was saved).
// The sounds are synthesized by the app (no audio files), so they are instant and do not depend on the browser's autoplay rules.
const PATTERN = { ok: "45", warn: "0,60,90,60", done: "0,50,70,130" } as const;
export type Feel = keyof typeof PATTERN;

type Bridge = { buzz?(p: string): void; tone?(kind: string): void };
const bridge = () => (window as unknown as { Haptics?: Bridge }).Haptics;

export const buzz = (kind: Feel) => {
  try {
    bridge()?.buzz?.(PATTERN[kind]);
  } catch {
    /* no haptics here */
  }
};

export const sound = (kind: Feel) => {
  try {
    bridge()?.tone?.(kind);
  } catch {
    /* no sound here */
  }
};

/** Vibrate and sound together. */
export const feel = (kind: Feel) => {
  buzz(kind);
  sound(kind);
};
