import { toast } from "sonner";
import { create } from "zustand";

/** Products being created in ADN for an order's row, by "line:branch": the row says so meanwhile. */
export const useCreating = create<{ pending: Record<string, string> }>(() => ({ pending: {} }));

export const markCreating = (key: string, name?: string) =>
  useCreating.setState((s) => {
    const pending = { ...s.pending };
    if (name) pending[key] = name;
    else delete pending[key];
    return { pending };
  });

// One at a time: two at once in one department would be given the same code.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Creates without holding her up: a notice follows it, with "Reintentar" if it fails (trying again is safe: a product
 * already made is found by its name). `job` answers what to tell her. ponytail: a page reload drops the notice and the
 * row's link, not the product.
 */
export function inBackground(label: string, job: () => Promise<string>) {
  const run = () => {
    const id = toast.loading(`Creando en ADN: ${label}`);
    queue = queue.then(() =>
      job().then(
        (done) => toast.success(done, { id, duration: 4000 }),
        (e) => toast.error(`${label}: ${e instanceof Error && e.message ? e.message : "no se pudo crear"}`, { id, duration: Infinity, action: { label: "Reintentar", onClick: run } }),
      ),
    );
  };
  run();
}
