"use client";

import { SHEET } from "@/components/reception/sheet";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { Button, Chip, Input, Modal, ModalContent, Spinner } from "@heroui/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/** "Otros nombres" of one product, family or group: seen, removed and added. Every change is saved at once. */
export default function AliasSheet({ branch, aliasKey, title, onClose, onSaved }: { branch: BusinessBranch; aliasKey: string; title: string; onClose: () => void; onSaved?: () => void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    authFetch(`/api/product-aliases?branch=${branch}&key=${encodeURIComponent(aliasKey)}`)
      .then((r) => r.json())
      .then((r) => (r.success ? setNames(r.names) : toast.error(r.message)))
      .catch(() => toast.error("No se pudieron cargar los nombres"));
  }, [branch, aliasKey]);

  const save = async (next: string[]) => {
    const before = names;
    setNames(next);
    const r = await authFetch("/api/product-aliases", { method: "PUT", body: JSON.stringify({ branch, key: aliasKey, names: next }) }).then((x) => x.json()).catch(() => null);
    if (r?.success) return onSaved?.();
    setNames(before);
    toast.error("No se pudo guardar");
  };
  const add = () => {
    const name = text.trim().toLowerCase();
    if (name.length < 2 || !names || names.includes(name)) return;
    setText("");
    save([...names, name]);
  };

  return (
    <Modal isOpen onClose={onClose} {...SHEET}>
      <ModalContent className="gap-3 p-4">
        <div className="pr-8">
          <p className="text-base">Otros nombres</p>
          <p className="text-xs text-soft-light">{title}</p>
        </div>
        {!names ? (
          <Spinner className="self-center py-4" />
        ) : (
          <div className="flex flex-wrap gap-2">
            {names.map((n) => (
              <Chip key={n} variant="flat" onClose={() => save(names.filter((x) => x !== n))}>
                {n}
              </Chip>
            ))}
            {!names.length && <p className="text-sm text-soft-light">Ninguno todavía. Escribe cómo lo llaman tus proveedores.</p>}
          </div>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input aria-label="Otro nombre" placeholder="Ej. moña" value={text} onValueChange={setText} maxLength={60} classNames={{ input: "max-sm:text-base" }} />
          <Button type="submit" variant="flat" isDisabled={!names || text.trim().length < 2}>
            Agregar
          </Button>
        </form>
      </ModalContent>
    </Modal>
  );
}
