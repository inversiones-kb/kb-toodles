"use client";

import { doc, onSnapshot } from "firebase/firestore";
import { useEffect, useRef } from "react";
import { db } from "@/firebaseConfig";
import type { BusinessBranch } from "@/types/businessBranch.types";

/** Calls `onChange` when something changes in the reception of these stores (see lib/reception-signal.ts). */
export default function useReceptionSignal(branches: BusinessBranch[], onChange: () => void) {
  const run = useRef(onChange);
  run.current = onChange;
  const key = branches.join();
  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const offs = (key ? (key.split(",") as BusinessBranch[]) : []).map((b) => {
      // The first snapshot is just today's state: the screen already loaded it.
      let first = true;
      return onSnapshot(
        doc(db, "reception_signals", b),
        () => {
          if (first) first = false;
          else run.current();
        },
        // Cannot watch (rule not published yet, or blocked): ask every 15 s instead.
        () => (poll ??= setInterval(() => run.current(), 15000)),
      );
    });
    return () => {
      offs.forEach((off) => off());
      clearInterval(poll);
    };
  }, [key]);
}
