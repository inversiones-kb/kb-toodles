"use client";

import { Button, Modal, ModalBody, ModalContent, ModalHeader, useDisclosure } from "@heroui/react";
import { IconVideo } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { authFetch } from "@/lib/auth-fetch";

type ClipInfo = { status: "none" | "pending" | "done"; can_request: boolean; url?: string; start?: string; end?: string };
const hm = (iso: string) => new Intl.DateTimeFormat("es-VE", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

// The camera's video of a closed shift's count (its last 25 minutes), cut by the store's clipper. Mismatched
// shifts get it on their own at night; any closed shift of a register with a camera can ask for it here.
export default function ShiftVideo({ balanceId }: { balanceId: string }) {
  const [clip, setClip] = useState<ClipInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const { isOpen, onOpen, onOpenChange } = useDisclosure();

  const load = useCallback(async () => {
    try {
      const j = await (await authFetch(`/api/clips/${balanceId}`)).json();
      if (j.success) setClip(j.clip);
    } catch {}
  }, [balanceId]);

  useEffect(() => {
    void load();
  }, [load]);

  // while it is being cut, look again every few seconds: it takes about a minute
  useEffect(() => {
    if (clip?.status !== "pending") return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [clip?.status, load]);

  const ask = async (force: boolean) => {
    setBusy(true);
    try {
      const j = await (await authFetch(`/api/clips/${balanceId}`, { method: "POST", body: JSON.stringify({ force }) })).json();
      if (!j.success) toast.error(j.message ?? "No se pudo pedir el video");
      else toast.success(j.rung ? "Pedido enviado: estará listo en un minuto" : "Pedido guardado: el servidor lo recogerá en menos de una hora");
      await load();
    } catch {
      toast.error("No se pudo pedir el video");
    } finally {
      setBusy(false);
    }
  };

  if (!clip) return null;
  if (clip.status === "none")
    return clip.can_request ? (
      <Button variant="flat" startContent={<IconVideo size={18} />} isLoading={busy} onPress={() => ask(false)}>
        Pedir video del cierre
      </Button>
    ) : null;

  if (clip.status === "pending")
    return (
      <div className="flex items-center gap-3 flex-wrap">
        <p className="text-sm text-soft-light">Preparando el video del cierre; se actualiza solo.</p>
        {clip.can_request ? (
          <Button size="sm" variant="light" isLoading={busy} onPress={() => ask(true)}>
            Pedir de nuevo
          </Button>
        ) : null}
      </div>
    );

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <Button color="primary" variant="flat" startContent={<IconVideo size={18} />} onPress={onOpen}>
          Ver video del cierre ({hm(clip.start!)} a {hm(clip.end!)})
        </Button>
        {clip.can_request ? (
          <Button size="sm" variant="light" isLoading={busy} onPress={() => ask(true)}>
            Recalcular
          </Button>
        ) : null}
      </div>
      <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="4xl" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>Video del cierre, {hm(clip.start!)} a {hm(clip.end!)}</ModalHeader>
          <ModalBody className="pb-6">{isOpen ? <video src={clip.url} controls autoPlay className="w-full rounded-xl bg-black" /> : null}</ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
