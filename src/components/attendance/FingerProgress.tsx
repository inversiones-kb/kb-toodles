"use client";

import { motion } from "framer-motion";

// The fingerprint icon of the button, drawn stroke by stroke as the finger is placed (1/3, 2/3, 3/3): the centre first, then the left
// strokes, then the outer arc. The gray ones underneath are the track. Same 24x24 drawing and stroke width as Tabler's IconFingerprint.
const STROKES = ["M18.9 7a8 8 0 0 1 1.1 5v1a6 6 0 0 0 .8 3", "M8 11a4 4 0 0 1 8 0v1a10 10 0 0 0 2 6", "M12 11v2a14 14 0 0 0 2.5 8", "M8 15a18 18 0 0 0 1.8 6", "M4.9 19a22 22 0 0 1 -.9 -7v-1a8 8 0 0 1 12 -6.95"];
const GROUPS = [[1, 2], [3, 4], [0]];

export function FingerProgress({ done }: { done: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" className="relative size-20 xs:size-[120px]" aria-hidden>
      {STROKES.map((d, i) => (
        <path key={i} d={d} stroke="currentColor" strokeOpacity={0.28} />
      ))}
      {GROUPS.map((group, g) =>
        group.map((i, k) => (
          <motion.path key={i} d={STROKES[i]} stroke="currentColor" initial={false} animate={{ pathLength: done > g ? 1 : 0, opacity: done > g ? 1 : 0 }} transition={{ duration: 0.65, ease: "easeOut", delay: done > g ? k * 0.18 : 0 }} />
        )),
      )}
    </svg>
  );
}
