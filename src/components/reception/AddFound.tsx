"use client";

import CameraCapture from "@/components/reception/CameraCapture";
import { MAIN_BUTTON, SHEET } from "@/components/reception/sheet";
import { Button, Input, Modal, ModalContent } from "@heroui/react";
import { IconCamera, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

/** The employee has something in his hands that is not on the list: photo, how many, and a name if he knows it. */
export default function AddFound({ send }: { send: (data: { count: number; name: string; image: string }) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [camera, setCamera] = useState(false);
  const [image, setImage] = useState("");
  const [count, setCount] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(count);

  const save = async () => {
    setBusy(true);
    const ok = await send({ count: n, name: name.trim(), image });
    setBusy(false);
    if (!ok) return toast.error("No se pudo agregar. Intenta de nuevo.");
    setOpen(false);
    setImage("");
    setCount("");
    setName("");
  };

  return (
    <>
      <Button variant="flat" className="h-14 shrink-0 text-base" startContent={<IconPlus size={20} />} onPress={() => setOpen(true)}>
        Hay un producto que no está aquí
      </Button>
      {open && !camera && (
        <Modal isOpen onClose={() => setOpen(false)} {...SHEET}>
          <ModalContent className="gap-3 p-4">
            <p className="pr-8 text-base">Producto que no está en la lista</p>
            <button type="button" onClick={() => setCamera(true)} className="mx-auto flex h-40 w-32 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-light/10">
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image} alt="Foto del producto" className="size-full object-cover" />
              ) : (
                <span className="flex flex-col items-center gap-1 text-sm text-soft-light">
                  <IconCamera size={32} />
                  Tomar foto
                </span>
              )}
            </button>
            <Input type="number" inputMode="numeric" label="¿Cuántas unidades hay?" value={count} onValueChange={(v) => setCount(v.replace(/\D/g, "").slice(0, 5))} />
            <Input label="¿Qué es? (si lo sabes)" value={name} maxLength={80} onValueChange={setName} />
            <Button className={`h-14 shrink-0 text-base ${MAIN_BUTTON}`} isLoading={busy} isDisabled={!image || !(n > 0)} onPress={save}>
              Agregar
            </Button>
          </ModalContent>
        </Modal>
      )}
      {camera && (
        <CameraCapture
          onCapture={(data) => {
            setImage(data);
            setCamera(false);
          }}
          onClose={() => setCamera(false)}
        />
      )}
    </>
  );
}
