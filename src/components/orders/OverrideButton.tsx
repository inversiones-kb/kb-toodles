"use client";

import type { StockOverride } from "@/types/stockOverride.types";
import { Button, Input, Popover, PopoverContent, PopoverTrigger } from "@heroui/react";
import { IconAdjustmentsHorizontal } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

/** Per-product exception to the minimum rules: leave it out, give it its own minimum, or go back to the rules. */
export default function OverrideButton({
  code, name, current, onSave, onRemove,
}: {
  code: string;
  name: string;
  current?: StockOverride;
  onSave: (code: string, name: string, change: { exclude: true } | { min: number }) => Promise<void>;
  onRemove: (code: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(current?.min !== undefined ? String(current.min) : "");
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await job();
      toast.success(ok);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  };
  const minValue = Number(min);
  const validMin = min.trim() !== "" && Number.isInteger(minValue) && minValue >= 0;

  return (
    <Popover isOpen={open} onOpenChange={setOpen} placement="left">
      <PopoverTrigger>
        <Button isIconOnly size="sm" variant={current ? "flat" : "light"} color={current ? "warning" : "default"} aria-label="Excepción de mínimo">
          <IconAdjustmentsHorizontal size={16} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 items-stretch gap-2 p-3">
        <p className="text-xs text-soft-light">
          {current?.exclude ? "Excluido del reporte." : current?.min !== undefined ? `Mínimo propio: ${current.min}.` : "Sigue las reglas."}
        </p>
        <Input
          size="sm"
          type="number"
          min={0}
          label="Mínimo propio"
          value={min}
          onValueChange={setMin}
          classNames={{ input: "max-sm:text-base" }}
        />
        <Button size="sm" color="primary" isLoading={busy} isDisabled={!validMin} onPress={() => run(() => onSave(code, name, { min: minValue }), "Mínimo guardado")}>
          Guardar mínimo
        </Button>
        <Button size="sm" variant="flat" isLoading={busy} onPress={() => run(() => onSave(code, name, { exclude: true }), "Producto excluido del reporte")}>
          No aplica (excluir)
        </Button>
        {current && (
          <Button size="sm" variant="light" isLoading={busy} onPress={() => run(() => onRemove(code), "Vuelve a las reglas")}>
            Volver a las reglas
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
