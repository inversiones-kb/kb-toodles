"use client";

import { useBranchRouter } from "@/hooks/useBranchRouter";
import { authFetch } from "@/lib/auth-fetch";
import { Button, Chip } from "@heroui/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type Row = { token: string; title: string; unit: string; expires_at: string; submitted_at: string | null; order_id: string | null; total: number; filled: number };

/** The "how much to order" links still waiting to become an order. */
export default function CountLists() {
  const router = useBranchRouter();
  const [lists, setLists] = useState<Row[]>([]);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    authFetch("/api/count-lists")
      .then((r) => r.json())
      .then((d) => d.success && setLists(d.lists))
      .catch(() => {});
  }, []);

  const order = async (token: string) => {
    setBusy(token);
    const data = await authFetch(`/api/count-lists/${token}/order`, { method: "POST" }).then((r) => r.json()).catch(() => null);
    if (data?.success) return router.push(`/dashboard/pedidos/${data.id}`);
    toast.error(data?.message ?? "No se pudo crear el pedido");
    setBusy("");
  };

  const remove = async (token: string) => {
    const res = await authFetch(`/api/count-lists/${token}`, { method: "DELETE" });
    if (!res.ok) return toast.error("No se pudo quitar");
    setLists((l) => l.filter((x) => x.token !== token));
  };

  const pending = lists.filter((l) => !l.order_id);
  if (!pending.length) return null;

  return (
    <ul aria-label="Listas por enlace" className="flex max-h-52 shrink-0 flex-col gap-2 overflow-auto">
      {pending.map((l) => {
        const expired = !l.submitted_at && l.expires_at < new Date().toISOString();
        return (
          <li key={l.token} className="flex flex-wrap items-center gap-2 rounded-2xl bg-layer-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">Lista: {l.title}</p>
              <p className="text-xs text-soft-light">{l.filled} de {l.total} con cantidad ({l.unit})</p>
            </div>
            <Chip size="sm" variant="flat" color={l.submitted_at ? "success" : expired ? "default" : "warning"}>
              {l.submitted_at ? "Respondida" : expired ? "Venció" : "Esperando"}
            </Chip>
            {!l.submitted_at && !expired && (
              <Button size="sm" variant="light" onPress={() => navigator.clipboard.writeText(`${location.origin}/conteo/${l.token}`).then(() => toast.success("Enlace copiado"))}>
                Copiar enlace
              </Button>
            )}
            <Button size="sm" variant="light" color="danger" onPress={() => remove(l.token)}>Quitar</Button>
            {l.filled > 0 && (
              <Button size="sm" color="primary" variant={l.submitted_at ? "solid" : "flat"} isLoading={busy === l.token} onPress={() => order(l.token)}>
                Crear pedido
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
