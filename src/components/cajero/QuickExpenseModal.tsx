"use client";

import { useState } from "react";
import { Button, Form, Modal, ModalBody, ModalContent, ModalHeader, Textarea } from "@heroui/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { createExpense } from "@/services/expense.service";
import { EXPENSE_AUTO_MIN_COP, MONEY_OUT_CHOICES } from "@/utils/clips";
import { createExpenseSchema, type ExpenseInput } from "@/validations/expense.validations";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Forgotten expense, saved from the close screen without leaving it. `sandbox`: nothing is saved.
export default function QuickExpenseModal({
  isOpen,
  onOpenChange,
  shiftId,
  checkoutNumber,
  branch,
  userId,
  sandbox,
  onSaved,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  shiftId: string;
  checkoutNumber: number;
  branch: BusinessBranch;
  userId: string;
  sandbox?: boolean;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    reset,
    watch,
    formState: { errors },
  } = useForm<ExpenseInput>({
    resolver: zodResolver(createExpenseSchema),
    defaultValues: { currency: "COP", branch, shift_id: shiftId, checkout_number: checkoutNumber },
  });

  const submit = handleSubmit(async (data) => {
    if (sandbox) {
      toast.success("Prueba: no se guardó nada.");
      return changeOpen(false);
    }
    if (!userId) return toast.error("No estás autenticado");
    setSaving(true);
    const res = await createExpense({ ...data, user_id: userId });
    setSaving(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reset({ currency: "COP", branch, shift_id: shiftId, checkout_number: checkoutNumber });
    onSaved();
    onOpenChange(false);
  });

  // Closing without saving clears what was typed, so the next time starts blank.
  const changeOpen = (open: boolean) => {
    if (!open) {
      reset({ currency: "COP", branch, shift_id: shiftId, checkout_number: checkoutNumber });
    }
    onOpenChange(open);
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={changeOpen} placement="center" isDismissable={!saving} hideCloseButton={saving}>
      <ModalContent>
        <ModalHeader>Anotar un gasto que faltaba</ModalHeader>
        <ModalBody className="pb-5">
          <Form
            onSubmit={(e) => {
              e.stopPropagation(); // this form lives inside the close form (React tree): its submit must not reach it
              void submit(e);
            }}
            className="flex flex-col gap-3"
          >
            <FormattedNumberInput control={control} name="amount" placeholder="¿Cuánto fue?" />
            {Number(watch("amount")) >= EXPENSE_AUTO_MIN_COP && (
              <div className="flex w-full flex-col gap-1.5">
                <p className="text-sm text-soft-light">¿Hace cuánto salió el dinero de la caja?</p>
                <div className="flex gap-1.5">
                  {MONEY_OUT_CHOICES.map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      radius="lg"
                      variant={(watch("money_out_min_ago") ?? 0) === m ? "solid" : "faded"}
                      color={(watch("money_out_min_ago") ?? 0) === m ? "primary" : "default"}
                      className="flex-1"
                      onPress={() => setValue("money_out_min_ago", m)}
                    >
                      {m === 0 ? "Ahora" : `${m} min`}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <Textarea
              aria-label="Motivo del gasto"
              placeholder="¿En qué se gastó?"
              variant="bordered"
              {...register("description")}
              isInvalid={Boolean(errors.description)}
              errorMessage={errors.description?.message}
            />
            <Button type="submit" color="primary" className="w-full" isLoading={saving}>
              Guardar gasto
            </Button>
          </Form>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
