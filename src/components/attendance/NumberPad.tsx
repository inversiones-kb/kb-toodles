"use client";

import { IconBackspace } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

// The post's own numeric keypad: the tablet is fixed and used with a raised finger, so the system keyboard (small keys, half the screen,
// system bars) is replaced by big keys and a display. Digits only; names and concepts, which need letters, keep the system keyboard.
// A physical keyboard also works (digits, Backspace, Enter), which is how it is tried on a computer.
type Props = { value: string; onChange: (v: string) => void; label: string; max?: number; money?: boolean; onEnter?: () => void };

const fmt = new Intl.NumberFormat("es-CO");

export function NumberPad({ value, onChange, label, max = 9, money = false, onEnter }: Props) {
  const latest = useRef({ value, onChange, onEnter });
  useEffect(() => {
    latest.current = { value, onChange, onEnter };
  });

  const press = (key: string) => {
    const { value: v, onChange: change } = latest.current;
    if (key === "back") return change(v.slice(0, -1));
    if (key === "clear") return change("");
    // No leading zeros (an ID number never has them; an amount is "0" or starts with another digit).
    change((v + key).replace(/^0+(?=\d)/, "").slice(0, max));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Enter") latest.current.onEnter?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [max]);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", money ? "000" : "clear", "0", "back"];
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <div className="rounded-2xl bg-layer-2 px-6 py-4 text-center">
        <p className="text-base text-soft-light">{label}</p>
        <p className="min-h-14 text-5xl font-semibold tabular-nums">{value ? (money ? "$ " : "") + fmt.format(Number(value)) : <span className="text-soft-light/30">{money ? "$ 0" : "—"}</span>}</p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === "back" ? "Borrar" : k === "clear" ? "Limpiar" : k}
            className="flex h-20 touch-manipulation select-none items-center justify-center rounded-2xl bg-layer-2 text-3xl font-medium text-light transition active:scale-95 active:bg-layer-3"
            onClick={() => press(k)}
          >
            {k === "back" ? <IconBackspace size={34} /> : k === "clear" ? <span className="text-xl text-soft-light">Limpiar</span> : k}
          </button>
        ))}
      </div>
    </div>
  );
}
