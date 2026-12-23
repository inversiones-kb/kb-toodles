// A short buzz as the answer to a finger, on the station's Android app (it exposes `window.Haptics`); in a browser there is nothing to buzz.
// "ok": one tap. "warn": two quick ones. "done": a longer tap, for what was saved.
const PATTERN = { ok: "45", warn: "0,60,90,60", done: "0,50,70,130" } as const;

export const buzz = (kind: keyof typeof PATTERN) => {
  try {
    (window as unknown as { Haptics?: { buzz(p: string): void } }).Haptics?.buzz(PATTERN[kind]);
  } catch {
    /* no haptics here */
  }
};
