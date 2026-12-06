"use client";

import { UNIT_SUGGESTIONS } from "@/utils/orders.utils";
import clsx from "clsx";

/** One-tap units (bulto, resma, millar...); anything else can still be typed in the box next to it. */
export default function UnitChips({ value, onPick }: { value: string; onPick: (unit: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {UNIT_SUGGESTIONS.map((u) => (
        <button
          key={u}
          type="button"
          onClick={() => onPick(u)}
          className={clsx(
            "cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors max-sm:py-1.5",
            value === u ? "border-primary bg-primary/20 text-primary" : "border-light/10 bg-light/5 hover:bg-light/10",
          )}
        >
          {u}
        </button>
      ))}
    </div>
  );
}
