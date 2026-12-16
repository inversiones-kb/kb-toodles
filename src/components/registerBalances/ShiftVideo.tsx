"use client";

import { Button, Modal, ModalBody, ModalContent, ModalHeader, useDisclosure } from "@heroui/react";
import { IconVideo } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";

type ClipInfo = { status: "none" | "pending" | "done"; url?: string; start?: string; end?: string };
const hm = (iso: string) => new Intl.DateTimeFormat("es-VE", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

// The camera's video of the count of a shift that did not match in pesos (cut at night by the store's clipper).
// Shows nothing for a shift that has none.
export default function ShiftVideo({ balanceId }: { balanceId: string }) {
  const [clip, setClip] = useState<ClipInfo | null>(null);
  const { isOpen, onOpen, onOpenChange } = useDisclosure();

  useEffect(() => {
    let live = true;
    authFetch(`/api/clips/${balanceId}`)
      .then((r) => r.json())
      .then((j) => live && j.success && setClip(j.clip))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [balanceId]);

  if (!clip || clip.status === "none") return null;
  if (clip.status === "pending")
    return <p className="text-sm text-soft-light">El video del conteo se está preparando; estará listo en la madrugada.</p>;

  return (
    <>
      <Button color="primary" variant="flat" startContent={<IconVideo size={18} />} onPress={onOpen}>
        Ver video del cierre ({hm(clip.start!)} a {hm(clip.end!)})
      </Button>
      <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="4xl" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>Video del cierre, {hm(clip.start!)} a {hm(clip.end!)}</ModalHeader>
          <ModalBody className="pb-6">
            {isOpen ? <video src={clip.url} controls autoPlay className="w-full rounded-xl bg-black" /> : null}
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
