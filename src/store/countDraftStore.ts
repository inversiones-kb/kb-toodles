import { authFetch } from "@/lib/auth-fetch";
import type { CountDraft, DraftItem } from "@/utils/count-list";
import { toast } from "sonner";
import { create } from "zustand";

// The shared "pedir por enlace" list. A change shows at once and is saved behind; if saving fails it is
// undone. Other people's changes arrive by asking again (see CountBar). The rules close Firestore to the
// browser, so no live listener.

type Changes = Record<string, DraftItem | null>;

let server: CountDraft = {};
let pending: Changes = {};
let writes = 0;

const apply = (base: CountDraft, changes: Changes) => {
  const next = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value) next[key] = value;
    else delete next[key];
  }
  return next;
};

export const useCountDraft = create<{
  items: CountDraft;
  load: () => Promise<void>;
  change: (changes: Changes) => Promise<void>;
}>((set, get) => {
  const show = () => {
    const items = apply(server, pending);
    // Unchanged answers must not redraw the screen.
    if (JSON.stringify(items) !== JSON.stringify(get().items)) set({ items });
  };
  return {
    items: {},
    async load() {
      const before = writes;
      const data = await authFetch("/api/count-lists/draft").then((r) => r.json()).catch(() => null);
      // An answer asked before one of her saves finished may not include it.
      if (!data?.success || before !== writes) return;
      server = data.items;
      show();
    },
    async change(changes) {
      pending = { ...pending, ...changes };
      show();
      const remove = Object.keys(changes).filter((k) => !changes[k]);
      const add = Object.fromEntries(Object.entries(changes).filter(([, v]) => v));
      const ok = await authFetch("/api/count-lists/draft", { method: "PATCH", body: JSON.stringify({ add, remove }) })
        .then((r) => r.ok)
        .catch(() => false);
      writes++;
      if (ok) server = apply(server, changes);
      else toast.error("No se pudo guardar en la lista por enlace");
      for (const [key, value] of Object.entries(changes)) if (pending[key] === value) delete pending[key];
      show();
    },
  };
});
