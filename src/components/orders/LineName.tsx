"use client";
import { authFetch } from "@/lib/auth-fetch";
import { useOrderStore } from "@/store/orderStore";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { linePieces } from "@/utils/invoice-match";
import type { OrderLine } from "@/validations/purchase-order.validations";
import { Spinner } from "@heroui/react";
import { IconPencil } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { create } from "zustand";

/** Rows whose suggestions are being looked for again, by line id. */
export const useSearching = create<{ ids: Record<string, boolean> }>(() => ({ ids: {} }));
const searching = (id: string, on: boolean) => useSearching.setState((s) => ({ ids: { ...s.ids, [id]: on } }));

/** Where the suggestions will be, loud enough not to be missed: a spinner and the shape of what is coming. */
export function Searching({ className = "" }: { className?: string }) {
  return (
    <div role="status" className={`flex flex-col gap-2 rounded-2xl border-2 border-primary/60 bg-primary/10 p-3 ${className}`}>
      <div className="flex items-center gap-2 text-base font-medium">
        <Spinner size="sm" /> Buscando sugerencias nuevas…
      </div>
      <p className="text-xs text-soft-light">Tarda unos 15 segundos.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-xl bg-light/10" />
        ))}
      </div>
    </div>
  );
}

/** A corrected name deserves new suggestions; only for a row she has not given a product. */
async function suggestAgain(id: string, b: BusinessBranch) {
  const { order } = useOrderStore.getState();
  const line = order?.lines.find((l) => l.id === id);
  if (!order || !line || line.links[b]) return;
  const text = line.description;
  searching(id, true);
  try {
    const cost = line.cost ? line.cost / (linePieces(line) ?? 1) : null;
    const d = await authFetch(`/api/orders/${order.id}/invoice`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ branch: b, text, cost }) }).then((r) => r.json());
    const now = useOrderStore.getState().order?.lines.find((l) => l.id === id);
    // Renamed again, or given a product, while we looked.
    if (!d.success || !now || now.description !== text || now.links[b]) return;
    useOrderStore.getState().patchLine(id, { options: { ...now.options, [b]: d.options.length ? d.options : undefined }, search: { ...now.search, [b]: d.search || undefined }, ambiguous: { ...now.ambiguous, [b]: false } });
  } catch {
    // The old suggestions stay.
  } finally {
    searching(id, false);
  }
}

/**
 * A row's name, edited where it is read and saved on leaving it: the invoice's words are often cut or unclear, and they
 * are all the store sees of a product without a code. Only the order changes: the supplier's memory keeps the invoice's
 * own text. `text` is what to show when that is not the description itself; with `locked` it is only text.
 */
export default function LineName({ line, text = line.description, locked, branch }: { line: OrderLine; text?: string; locked?: boolean; /** Where its suggestions are on screen. */ branch?: BusinessBranch }) {
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  const value = draft ?? text;
  if (locked) return <>{text}</>;

  const save = () => {
    const description = draft?.trim();
    if (!cancelled.current && description && description !== text) {
      useOrderStore.getState().patchLine(line.id, { description });
      if (branch) suggestAgain(line.id, branch);
    }
    cancelled.current = false;
    setDraft(null);
  };

  return (
    <span className="inline-flex max-w-full items-start gap-1">
      {/* The hidden copy gives the field the size of its words. */}
      <span className="inline-grid min-w-0">
        <span aria-hidden className="invisible whitespace-pre-wrap break-words [grid-area:1/1]">{value || " "}</span>
        <textarea
          ref={field}
          aria-label="Nombre del producto"
          rows={1}
          maxLength={200}
          value={value}
          className="w-0 min-w-full resize-none overflow-hidden rounded-sm bg-transparent p-0 outline-none [grid-area:1/1] focus:bg-light/10"
          onChange={(e) => setDraft(e.target.value.replace(/\n/g, " "))}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            cancelled.current = e.key === "Escape";
            e.currentTarget.blur();
          }}
        />
      </span>
      <button type="button" tabIndex={-1} aria-label="Cambiar el nombre" className="shrink-0 p-0.5 text-soft-light" onClick={() => field.current?.focus()}>
        <IconPencil size={16} />
      </button>
    </span>
  );
}
