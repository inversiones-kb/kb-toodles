"use client";

import { Button } from "@heroui/react";
import { IconArrowRight, IconBackspace } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

// The post's own numeric keypad: the tablet is fixed and used with a raised finger, so the system keyboard (small keys, half the screen,
// system bars) is replaced by big keys and a display. Digits only; names and concepts, which need letters, keep the system keyboard.
// A physical keyboard also works (digits, Backspace, Enter), which is how it is tried on a computer.
type Props = {
  value: string;
  onChange: (v: string) => void;
  label: string;
  max?: number;
  money?: boolean;
  /** The square button at the end of the display, and Enter on a physical keyboard. */
  onSubmit?: () => void;
  submitDisabled?: boolean;
  submitLoading?: boolean;
};

const fmt = new Intl.NumberFormat("es-CO");

export function NumberPad({ value, onChange, label, max = 9, money = false, onSubmit, submitDisabled, submitLoading }: Props) {
  const latest = useRef({ value, onChange, onSubmit, blocked: !!submitDisabled || !!submitLoading });
  useEffect(() => {
    latest.current = { value, onChange, onSubmit, blocked: !!submitDisabled || !!submitLoading };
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
      else if (e.key === "Enter" && !latest.current.blocked) latest.current.onSubmit?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [max]);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", money ? "000" : "clear", "0", "back"];
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <div className="flex gap-3">
        <div className="flex min-h-24 flex-1 xs:min-h-28 flex-col justify-center rounded-2xl bg-layer-2 px-4 py-3 text-center xs:px-6 xs:py-4">
          <p className="text-base text-soft-light">{label}</p>
          <p className="min-h-12 text-4xl xs:min-h-14 xs:text-5xl font-semibold tabular-nums">{value ? (money ? "$ " : "") + fmt.format(Number(value)) : <span className="text-soft-light/30">{money ? "$ 0" : "—"}</span>}</p>
        </div>
        {onSubmit && (
          <Button isIconOnly aria-label="Continuar" className="size-24 shrink-0 xs:size-28 rounded-2xl" color="primary" isLoading={submitLoading} isDisabled={submitDisabled} onPress={onSubmit}>
            <IconArrowRight size={44} />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === "back" ? "Borrar" : k === "clear" ? "Limpiar" : k}
            className="flex h-16 touch-manipulation xs:h-20 select-none items-center justify-center rounded-2xl bg-layer-2 text-2xl font-medium xs:text-3xl text-light transition active:scale-95 active:bg-layer-3"
            onClick={() => press(k)}
          >
            {k === "back" ? <IconBackspace size={34} /> : k === "clear" ? <span className="text-xl text-soft-light">Limpiar</span> : k}
          </button>
        ))}
      </div>
    </div>
  );
}
