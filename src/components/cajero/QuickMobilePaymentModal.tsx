"use client";

import { useState } from "react";
import { Button, Form, Input, Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import AmountCheck, { amountAccepted } from "@/components/forms/AmountCheck";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { createMobilePayment } from "@/services/mobile-payment.service";
import { createMobilePaymentSchema, type MobilePaymentInput } from "@/validations/mobile_payment.validations";
import type { BusinessBranch } from "@/types/businessBranch.types";

// Forgotten mobile payment, saved from the close screen without leaving it. `sandbox`: nothing is saved.
export default function QuickMobilePaymentModal({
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
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const blank = { branch, amount: 0, ref: "", shift_id: shiftId, checkout_number: checkoutNumber };
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<MobilePaymentInput>({ resolver: zodResolver(createMobilePaymentSchema), defaultValues: blank });
  const amount = Number(watch("amount"));

  const submit = handleSubmit(async (data) => {
    if (!amountAccepted(data.amount, confirmed)) return toast.error("Confirma que el monto está correcto");
    if (sandbox) {
      toast.success("Prueba: no se guardó nada.");
      return changeOpen(false);
    }
    if (!userId) return toast.error("No estás autenticado");
    setSaving(true);
    const res = await createMobilePayment({ ...data, user_id: userId });
    setSaving(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reset(blank);
    setConfirmed(null);
    onSaved();
    onOpenChange(false);
  });

  // Closing without saving clears what was typed, so the next time starts blank.
  const changeOpen = (open: boolean) => {
    if (!open) {
      reset(blank);
    setConfirmed(null);
    }
    onOpenChange(open);
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={changeOpen} placement="center" isDismissable={!saving} hideCloseButton={saving}>
      <ModalContent>
        <ModalHeader>Anotar un pago móvil que faltaba</ModalHeader>
        <ModalBody className="pb-5">
          <Form
            onSubmit={(e) => {
              e.stopPropagation(); // this form lives inside the close form (React tree): its submit must not reach it
              void submit(e);
            }}
            className="flex flex-col gap-3"
          >
            <Input
              placeholder="Referencia"
              aria-label="Referencia"
              variant="bordered"
              radius="lg"
              classNames={{ base: "w-full", inputWrapper: "h-12" }}
              isInvalid={Boolean(errors.ref?.message)}
              errorMessage={errors.ref?.message}
              {...register("ref")}
            />
            <FormattedNumberInput
              control={control}
              name="amount"
              placeholder="Cantidad en bolívares"
              startContent={<span className="text-soft-light">Bs</span>}
            />
            <AmountCheck amount={amount} confirmed={confirmed} onConfirm={setConfirmed} />
            <Button type="submit" color="primary" className="w-full" isLoading={saving} isDisabled={!amountAccepted(amount, confirmed)}>
              Guardar pago móvil
            </Button>
          </Form>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
