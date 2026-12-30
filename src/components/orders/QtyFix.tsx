"use client";

import { Input } from "@heroui/react";
import { IconPencil } from "@tabler/icons-react";
import { useState } from "react";

/** A quantity the reading got wrong: tap it, type the right one, Enter. Anything that is not above zero is ignored. */
export default function QtyFix({ value, text, onSave }: { value: number; /** How it reads, "62 und". */ text: string; onSave: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  if (typed === null)
    return (
      <button type="button" aria-label={`Corregir la cantidad: ${text}`} className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-4 hover:text-light" onClick={() => setTyped(String(value))}>
        {text}
        <IconPencil size={13} />
      </button>
    );
  const save = () => {
    const next = Number(typed.replace(",", "."));
    if (next > 0 && next !== value) onSave(next);
    setTyped(null);
  };
  return <Input autoFocus size="sm" inputMode="decimal" aria-label="Cantidad" className="w-24" classNames={{ input: "text-center text-base" }} value={typed} onValueChange={setTyped} onFocus={(e) => (e.target as HTMLInputElement).select()} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />;
}
