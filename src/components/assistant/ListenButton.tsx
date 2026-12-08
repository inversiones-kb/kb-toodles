"use client";

import { authFetch } from "@/lib/auth-fetch";
import { IconVolume } from "@tabler/icons-react";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

// One player for the whole chat. Created on the first tap, which is what lets phones
// play audio that arrives seconds later.
let context: AudioContext | null = null;
let stopCurrent: (() => void) | null = null;

/** Reads one answer aloud, with the same voice on every device. */
export default function ListenButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const audio = useRef<AudioBuffer | null>(null);
  // Bumped on every stop, so audio still on its way is not played.
  const turn = useRef(0);
  const source = useRef<AudioBufferSourceNode | null>(null);

  const stop = () => {
    turn.current++;
    source.current?.stop();
    source.current = null;
    setState("idle");
  };

  // Leaving the screen silences it.
  useEffect(
    () => () => {
      turn.current++;
      source.current?.stop();
    },
    [],
  );

  const play = async () => {
    stopCurrent?.();
    stopCurrent = stop;
    const mine = ++turn.current;
    context ??= new AudioContext();
    context.resume();
    try {
      if (!audio.current) {
        setState("loading");
        const res = await authFetch("/api/assistant/speak", { method: "POST", body: JSON.stringify({ text: text.slice(0, 700) }) });
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "No pude generar el audio.");
        audio.current = await context.decodeAudioData(await res.arrayBuffer());
      }
      if (mine !== turn.current) return;
      const node = context.createBufferSource();
      node.buffer = audio.current;
      node.connect(context.destination);
      node.onended = () => mine === turn.current && setState("idle");
      node.start();
      source.current = node;
      setState("playing");
    } catch (e) {
      if (mine !== turn.current) return;
      toast.error(e instanceof Error ? e.message : "Error de red");
      setState("idle");
    }
  };

  return (
    <button
      type="button"
      onClick={state === "idle" ? play : stop}
      className="flex w-fit cursor-pointer items-center gap-1.5 rounded-full py-1 pr-2 text-xs text-soft-light transition-colors hover:text-light"
    >
      <span className="flex size-[18px] items-center justify-center">
        {state === "idle" ? (
          <IconVolume size={18} />
        ) : (
          <span className={clsx("bars", state === "loading" && "bars-waiting")} aria-hidden>
            <i />
            <i />
            <i />
          </span>
        )}
      </span>
      {state === "loading" ? "Preparando audio…" : state === "playing" ? "Detener" : "Escuchar"}
    </button>
  );
}
