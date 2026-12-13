"use client";

import CardTitle from "@/components/home/CardTitle";

import {
  Button,
  Form,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  Switch,
  useDisclosure,
} from "@heroui/react";
import {
  Controller,
  SubmitHandler,
  useFieldArray,
  useForm,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAuthStore } from "@/app/context/AuthProvider";
import {
  createRegisterBalanceSchema,
  RegisterBalance,
  RegisterBalanceInput,
} from "@/validations/registerBalance.validations";
import {
  createRegisterBalance,
  updateRegisterBalance,
} from "@/services/register-balance.service";
import InputGroupSection from "@/components/forms/InputGroupSection";
import { moneyFormatter } from "@/utils/formatters";
import {
  IconArrowNarrowLeft,
  IconCashRegister,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { where } from "firebase/firestore";
import EmptyState from "@/components/general/EmptyState";
import Link from "next/link";
import { Expense } from "@/validations/expense.validations";
import BranchLink from "@/components/general/BranchLink";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { BusinessBranch } from "@/types/businessBranch.types";
import { NumericFormat } from "react-number-format";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { MobilePayment } from "@/validations/mobile_payment.validations";
import { useCheckoutStore } from "@/store/useCheckoutStore";
import { getCloseWarnings, getClosingTime } from "@/actions/checkout.actions";
import { auth } from "@/firebaseConfig";
import { caracasDay, closingTime } from "@/utils/checkout.utils";
import { useDoc } from "@/hooks/useDoc";
import { useFocusNextFieldOnEnter } from "@/utils/formKeyNav";
import ExpenseRow from "@/components/cajero/ExpenseRow";
import MobilePaymentRow from "@/components/cajero/MobilePaymentRow";
import CloseSummary from "@/components/cajero/CloseSummary";
import BaseCounter from "@/components/cajero/BaseCounter";
import { baseStatus, baseTotal, EMPTY_BASE } from "@/utils/cash-base";

// Firestore hands back a Timestamp where the type says Date.
const toDate = (value: unknown): Date =>
  (value as { toDate?: () => Date })?.toDate?.() ?? new Date(value as Date);

export default function CashierRegisterBalancePage() {
  const user = useAuthStore((store) => store.user);
  const branch = useParams().branch as BusinessBranch;

  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const [pendingData, setPendingData] = useState<RegisterBalanceInput | null>(
    null,
  );
  // undefined = still asking ADN, null = could not check.
  const [warnings, setWarnings] = useState<string[] | null | undefined>();

  const { currentShift } = useCheckoutStore();

  const { data: shift, isLoading: shiftLoading } = useDoc<RegisterBalance>(
    "register_balances",
    currentShift?.shift_id,
  );

  /*  const {
    data: activeShifts,
    isLoading: shiftLoading,
    error,
    refetch,
  } = useCollectionQuery<RegisterBalance>(
    "register_balances",
    [
      where("id", "==", currentShift?.shift_id || ""),
      where("status", "==", "OPEN"),
    ],
    [user?.uid],
  ); */

  /* const shift = activeShifts[0]; */

  const {
    data: expenses,
    isLoading: expensesLoading,
    refetch: refetchExpenses,
  } = useCollectionQuery<Expense>(
    "expenses",
    [
      where("shift_id", "==", shift ? shift.id : ""),
      where("is_deleted", "==", false),
    ],
    [shift],
    undefined,
    !!shift,
  );

  const {
    data: mobilePayments,
    isLoading: mobilePaymentsLoading,
    refetch: refetchMobilePayments,
  } = useCollectionQuery<MobilePayment>(
    "mobile_payments",
    [
      where("shift_id", "==", shift ? shift.id : ""),
      where("is_deleted", "==", false),
    ],
    [shift],
    undefined,
    !!shift,
  );

  const {
    register,
    setValue,
    control,
    reset,
    watch,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterBalanceInput>({
    resolver: zodResolver(createRegisterBalanceSchema),
    defaultValues: {
      is_fiscal: false,
      checkout_number: 1,
      money: {
        bs: {
          mobile: 0,
          mobile_system: 0,
          pos_system: 0,
          pos: 0,
          pos_batches: [],
        },
        cop: { cash: 0, system: 0, base: EMPTY_BASE },
        usd: {
          rate1: 0,
          rate2: 0,
          rate3: 0,
          cash1: 0,
          cash2: 0,
          cash3: 0,
        },
      },
      status: "PENDING",
      branch,
    },
  });

  const {
    fields: posBatchesFields,
    append,
    remove,
  } = useFieldArray({
    control,
    name: "money.bs.pos_batches", // La ruta exacta en tu Zod schema
  });

  const [isLoading, setIsLoading] = useState(false);
  const router = useBranchRouter();
  const formContainerRef = useRef<HTMLDivElement>(null);
  useFocusNextFieldOnEnter(formContainerRef);

  const handlePreSubmit: SubmitHandler<RegisterBalanceInput> = async (data) => {
    if (!shift) return;
    setPendingData(data);
    setWarnings(undefined);
    onOpen();
    // Kept so leaving to add a missing payment or expense does not lose the count.
    sessionStorage.setItem(`close-${shift.id}`, JSON.stringify(data.money));
    const own = { pos: bsPosTotal, mobile: totalMobilePayments };
    const result = await auth.currentUser
      ?.getIdToken()
      .then((token) => getCloseWarnings(shift.id, own, token))
      .catch(() => null);
    setWarnings(result ?? null);
  };

  const onSubmit = async () => {
    if (!pendingData || !shift) return;

    setIsLoading(true);

    if (!user) return toast.error("No estás autenticado");

    const stamped = await getClosingTime(shift.id, await auth.currentUser?.getIdToken()).catch(() => null);

    const res = await updateRegisterBalance(shift.id, {
      // Fallback keeps the close on the opening day even if the lookup fails.
      closed_at: stamped
        ? new Date(stamped)
        : closingTime(toDate(shift.open_at), new Date()),
      money: pendingData.money,
      z_report_number: pendingData.z_report_number,
      is_fiscal: pendingData.is_fiscal,
      status: pendingData.status,
    });

    setIsLoading(false);

    if (!res.success) {
      return toast.error(res.message);
    }

    sessionStorage.removeItem(`close-${shift.id}`);
    toast.success(res.message);
    return router.push("/cajero");
  };

  console.log(errors);
  const isFiscal = watch("is_fiscal");

  useEffect(() => {
    if (!shiftLoading && shift) {
      const draft = sessionStorage.getItem(`close-${shift.id}`);
      reset({
        checkout_number: shift.checkout_number,
        is_fiscal: false,
        money: draft ? JSON.parse(draft) : {
          bs: {
            mobile: 0,
            mobile_system: 0,
            pos_system: 0,
            pos: 0,
            pos_batches: [],
          },
          cop: { system: 0, cash: 0, base: EMPTY_BASE },
          usd: {
            rate1: 0,
            rate2: 0,
            rate3: 0,
            cash1: 0,
            cash2: 0,
            cash3: 0,
          },
        },
        status: "PENDING",
        branch,
      });
    }
  }, [shiftLoading]);

  const usd1 =
    Number(watch("money.usd.rate1")) * Number(watch("money.usd.cash1"));
  const usd2 =
    Number(watch("money.usd.rate2")) * Number(watch("money.usd.cash2"));
  const usd3 =
    Number(watch("money.usd.rate3")) * Number(watch("money.usd.cash3"));

  const totalExpenses = expenses.reduce((acc, item) => acc + item.amount, 0);

  const totalMobilePayments = mobilePayments.reduce(
    (acc, item) => acc + item.amount,
    0,
  );

  useEffect(() => {
    if (!expensesLoading && expenses) {
      setValue("total_expenses", totalExpenses);
    }
    if (!mobilePaymentsLoading && mobilePayments) {
      setValue("total_mobile_payments", totalMobilePayments);
    }
  }, [expensesLoading, mobilePaymentsLoading]);

  const doubts =
    Boolean(warnings?.length) || !baseStatus(baseTotal(pendingData?.money.cop.base)).ok;

  const bsPosBatches = watch("money.bs.pos_batches") || [];

  const bsPosTotal = bsPosBatches.reduce(
    (acc, batch) => acc + Number(batch.amount),
    0,
  );

  useEffect(() => {
    setValue("money.bs.pos", bsPosTotal);

    setValue("money.bs.mobile", totalMobilePayments);
  }, [bsPosTotal, totalMobilePayments]);

  return (
    <main className="flex gap-5 h-full p-8 justify-center items-center">
      {/* CHART SECTION */}
      <section className="w-full h-fit max-h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4 max-w-2xl">
        <CardTitle
          Icon={IconCashRegister}
          title={`Cerrar caja ${shift ? shift.checkout_number : "..."}`}
          backButton={true}
        />

        <div
          className="w-full overflow-y-auto h-full flex justify-center p-8 pb-8"
          ref={formContainerRef}
        >
          <Form onSubmit={handleSubmit(handlePreSubmit)} className="w-full h-fit">
            {/* Confirmation Modal */}
            <Modal isOpen={isOpen} onOpenChange={onOpenChange} scrollBehavior="inside">
              <ModalContent>
                {(onClose) => (
                  <>
                    <ModalHeader className="flex flex-col gap-1">
                      ¿Confirmar el cierre de caja?
                    </ModalHeader>
                    <ModalBody>
                      {pendingData ? (
                        <CloseSummary
                          money={pendingData.money}
                          expenses={expenses}
                          mobilePayments={mobilePayments}
                          warnings={warnings}
                        />
                      ) : null}
                    </ModalBody>
                    <ModalFooter>
                      <Button color="danger" variant="light" onPress={onClose}>
                        Volver a revisar
                      </Button>
                      <Button
                        color={doubts ? "warning" : "primary"}
                        isDisabled={warnings === undefined}
                        isLoading={isLoading}
                        onPress={onSubmit}
                      >
                        {doubts ? "Cerrar de todos modos" : "Confirmar cierre"}
                      </Button>
                    </ModalFooter>
                  </>
                )}
              </ModalContent>
            </Modal>

            {shiftLoading ? (
              <div className="w-full flex justify-center">
                <Spinner label="Cargando turno..." />
              </div>
            ) : null}

            {!shiftLoading ? (
              shift ? (
                <>
                  <h2 className="text-2xl text-center w-full font-semibold mb-4">
                    Completa el formulario
                  </h2>
                  <InputGroupSection title="Datos de la caja">
                    <div className="flex gap-4">
                      <Switch
                        isSelected={watch("is_fiscal")}
                        onValueChange={(value) => setValue("is_fiscal", value)}
                        className="w-full"
                      >
                        ¿Es fiscal?
                      </Switch>

                      <Input
                        isDisabled={!isFiscal}
                        type="number"
                        aria-label="Reporte Z"
                        classNames={{
                          base: "w-full",
                          inputWrapper: "h-12",
                        }}
                        startContent={
                          <p className="font-medium text-stone-300">#</p>
                        }
                        placeholder="Número de reporte Z"
                        variant="bordered"
                        size="md"
                        radius="lg"
                        isInvalid={Boolean(errors.z_report_number?.message)}
                        errorMessage={errors.z_report_number?.message}
                        {...register("z_report_number")}
                      />
                    </div>
                  </InputGroupSection>

                  <div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col">
                    <BaseCounter control={control} base={watch("money.cop.base")} />

                    <div className="flex flex-col gap-2 w-full py-3">
                      <h3 className="text-lg font-semibold">
                        Paso 2: cuenta los pesos de las ventas
                      </h3>
                      <p className="text-sm text-soft-light">
                        Todos los demás pesos, sin la base que ya apartaste.
                      </p>
                      <FormattedNumberInput
                        control={control}
                        name="money.cop.cash"
                        placeholder="Pesos de las ventas"
                      />
                    </div>

                    <InputGroupSection title="Dólares">
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate1"
                          placeholder="Tasa 1"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash1"
                          placeholder="Efectivo 1"
                        />
                      </div>
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate2"
                          placeholder="Tasa 2"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash2"
                          placeholder="Efectivo 2"
                        />
                      </div>

                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate3"
                          placeholder="Tasa 3"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash3"
                          placeholder="Efectivo 3"
                        />
                      </div>
                    </InputGroupSection>

                    <InputGroupSection title="Punto">
                      {posBatchesFields.map((field, index) => (
                        <div key={field.id} className="flex items-start gap-2">
                          {/* Input para el Número de Lote */}
                          <div className="flex-1">
                            <FormattedNumberInput
                              control={control}
                              name={`money.bs.pos_batches.${index}.batch_number`}
                              placeholder={`Lote #${index + 1}`}
                            />
                          </div>

                          {/* Input para el Monto */}
                          <div className="flex-1">
                            <FormattedNumberInput
                              control={control}
                              name={`money.bs.pos_batches.${index}.amount`}
                              placeholder={"Monto (Bs)"}
                            />
                          </div>

                          <Button
                            isIconOnly
                            color="danger"
                            variant="flat"
                            className="mt-2"
                            onPress={() => remove(index)}
                          >
                            <IconTrash size={18} />
                          </Button>
                        </div>
                      ))}

                      <Button
                        variant="flat"
                        color="default"
                        startContent={<IconPlus size={18} />}
                        onPress={() => append({ batch_number: 0, amount: 0 })}
                      >
                        Añadir otro lote
                      </Button>

                      {/* <div className="flex gap-2">
                        <Input
                          type="number"
                          aria-label="Monto bs"
                          classNames={{
                            base: "w-full",
                            inputWrapper: "h-12",
                          }}
                          startContent={
                            <p className="font-medium text-stone-300">$</p>
                          }
                          placeholder="Monto bs"
                          variant="bordered"
                          size="md"
                          radius="lg"
                          isInvalid={Boolean(errors.money?.bs?.pos)}
                          errorMessage={errors.money?.bs?.pos?.message}
                          {...register("money.bs.pos")}
                        />

                        <Input
                          type="number"
                          aria-label="Número de lote"
                          classNames={{
                            base: "w-full",
                            inputWrapper: "h-12",
                          }}
                          startContent={
                            <p className="font-medium text-stone-300">#</p>
                          }
                          placeholder="Lote"
                          variant="bordered"
                          size="md"
                          radius="lg"
                          isInvalid={Boolean(errors.money?.bs?.batch_number)}
                          errorMessage={errors.money?.bs?.batch_number?.message}
                          {...register("money.bs.batch_number")}
                        />
                      </div> */}
                    </InputGroupSection>

                    {/* <InputGroupSection title="Pago móvil">
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name={"money.bs.mobile"}
                          placeholder={"Monto (Bs)"}
                        />
                      </div>
                    </InputGroupSection> */}
                  </div>

                  <div className="py-4 w-full">
                    <InputGroupSection title="Datos de los gastos">
                      {expensesLoading ? (
                        <Spinner label="Cargando gastos..." />
                      ) : null}

                      {!expensesLoading && expenses ? (
                        expenses.length ? (
                          <div className="flex flex-col gap-1.5">
                            {expenses.map((expense) => (
                              <ExpenseRow
                                key={expense.id}
                                expense={expense}
                                editable={shift.status === "OPEN"}
                                onChanged={refetchExpenses}
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-soft-light">
                            No hay gastos registrados
                          </p>
                        )
                      ) : null}
                    </InputGroupSection>
                  </div>

                  <div className="py-4 w-full">
                    <InputGroupSection title="Datos de los pago móvil">
                      {mobilePaymentsLoading ? (
                        <Spinner label="Cargando pagos móvil..." />
                      ) : null}

                      {!mobilePaymentsLoading && mobilePayments ? (
                        mobilePayments.length ? (
                          <div className="flex flex-col gap-1.5">
                            {mobilePayments.map((payment) => (
                              <MobilePaymentRow
                                key={payment.id}
                                payment={payment}
                                editable={shift.status === "OPEN"}
                                onChanged={refetchMobilePayments}
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-soft-light">
                            No hay pagos móvil registrados
                          </p>
                        )
                      ) : null}
                    </InputGroupSection>
                  </div>

                  <InputGroupSection title="Resumen de caja">
                    <div className="flex flex-col">
                      <div className="flex items-center justify-between gap-4">
                        <p className="font-light text-sm text-soft-light">
                          Total de bolívares
                        </p>
                        <span className="flex-1 h-px border-b border-soft-light/40 rounded-full border-dashed" />
                        <p className="font-light text-sm text-soft-light">
                          $
                          {moneyFormatter.format(
                            Number(watch("money.bs.mobile")) +
                              Number(bsPosTotal),
                          )}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <p className="font-light text-sm text-soft-light">
                          Total de dólares
                        </p>
                        <span className="flex-1 h-px border-b border-soft-light/40 rounded-full border-dashed" />
                        <p className="font-light text-sm text-soft-light">
                          ${moneyFormatter.format(Number(usd1 + usd2 + usd3))}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <p className="font-light text-sm text-soft-light">
                          Total de gastos
                        </p>
                        <span className="flex-1 h-px border-b border-soft-light/40 rounded-full border-dashed" />
                        <p className="font-light text-sm text-soft-light">
                          ${moneyFormatter.format(Number(totalExpenses))}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <p className="text-light text-lg">Venta del día</p>
                        <span className="flex-1 h-px border-b border-soft-light/40 rounded-full border-dashed" />
                        <p className="text-light text-lg">
                          $
                          {moneyFormatter.format(
                            Number(watch("money.cop.cash")) +
                              (usd1 + usd2 + usd3) +
                              totalExpenses,
                          )}
                        </p>
                      </div>
                    </div>
                  </InputGroupSection>

                  <Button
                    type="submit"
                    color="primary"
                    className="w-full mt-4"
                    isLoading={isLoading}
                  >
                    Guardar nuevo cuadre de caja
                  </Button>
                </>
              ) : (
                <EmptyState
                  title="No hay un turno abierto"
                  actionContent={
                    <Button
                      as={BranchLink}
                      href="/cajero"
                      startContent={<IconArrowNarrowLeft />}
                    >
                      Volver
                    </Button>
                  }
                />
              )
            ) : null}
          </Form>
        </div>
      </section>
    </main>
  );
}
