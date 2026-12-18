"use client";

import InputGroupSection from "@/components/forms/InputGroupSection";
import CardTitle from "@/components/home/CardTitle";
import {
  Button,
  Input,
  Form,
  Switch,
  useDisclosure,
  Spinner,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalContent,
  Modal,
} from "@heroui/react";
import { toast } from "sonner";
import { zodResolver } from "@hookform/resolvers/zod";
import { IconArrowNarrowLeft, IconCashRegister } from "@tabler/icons-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { SubmitHandler, useForm } from "react-hook-form";
import { moneyFormatter } from "@/utils/formatters";
import {
  createRegisterBalanceSchema,
  RegisterBalance,
  RegisterBalanceInput,
} from "@/validations/registerBalance.validations";
import { updateRegisterBalance } from "@/services/register-balance.service";
import { useDoc } from "@/hooks/useDoc";
import EmptyState from "@/components/general/EmptyState";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { where } from "firebase/firestore";
import PuntoDayChip from "@/components/registerBalances/PuntoDayChip";
import ShiftVideo from "@/components/registerBalances/ShiftVideo";
import { shiftHasCamera } from "@/utils/clips";
import { dayPunto } from "@/utils/reconciliation.utils";
import { caracasDay } from "@/utils/checkout.utils";
import { Expense } from "@/validations/expense.validations";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { dateToString } from "@/utils/dateUtils";
import { transformExpense } from "@/utils/normalizers/normalizeExpenses";
import { FormattedNumberInput } from "@/components/forms/FormattedNumberInput";
import { MobilePayment } from "@/validations/mobile_payment.validations";
import { transformMobilePayment } from "@/utils/normalizers/normalizeMobilePayments";
import ExpenseRow from "@/components/cajero/ExpenseRow";
import MobilePaymentRow from "@/components/cajero/MobilePaymentRow";
import BaseRecord from "@/components/registerBalances/BaseRecord";
import {
  adminUpdateExpense,
  adminDeleteExpense,
} from "@/services/expense.service";
import {
  adminUpdateMobilePayment,
  adminDeleteMobilePayment,
} from "@/services/mobile-payment.service";

export default function CheckRegisterBalancePage() {
  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const { id } = useParams();
  const [pendingData, setPendingData] = useState<RegisterBalanceInput | null>(
    null,
  );

  const {
    data,
    isLoading: docIsLoading,
    error,
    refetch: refetchShift,
  } = useDoc<RegisterBalance>("register_balances", id?.toString());

  // The register's other shifts of the same day: the terminal's batch is per register and day.
  const openDay = data?.open_at
    ? caracasDay(
        (data.open_at as unknown as { toDate?: () => Date }).toDate?.() ?? new Date(data.open_at),
      )
    : "";
  const { data: dayShifts } = useCollectionQuery<RegisterBalance>(
    "register_balances",
    [
      where("open_at", ">=", new Date(`${openDay}T00:00:00-04:00`)),
      where("open_at", "<=", new Date(`${openDay}T23:59:59.999-04:00`)),
    ],
    [openDay],
    (d) => ({ ...d.data(), id: d.id }) as RegisterBalance,
    Boolean(openDay),
  );
  const puntoDay = data ? dayPunto(data, dayShifts) : null;

  const {
    data: expenses,
    isLoading: expensesLoading,
    refetch: refetchExpenses,
  } = useCollectionQuery<Expense>(
    "expenses",
    [
      where("shift_id", "==", data?.id || ""),
      where("is_deleted", "==", false),
    ],
    [data?.id],
    transformExpense,
  );

  const {
    data: mobilePayments,
    isLoading: mobilePaymentsLoading,
    refetch: refetchMobilePayments,
  } = useCollectionQuery<MobilePayment>(
    "mobile_payments",
    [
      where("shift_id", "==", data?.id || ""),
      where("is_deleted", "==", false),
    ],
    [data?.id],
    transformMobilePayment,
  );

  const {
    register,
    control,
    setValue,
    watch,
    reset,
    getValues,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterBalanceInput>({
    resolver: zodResolver(createRegisterBalanceSchema),
    defaultValues: {
      is_fiscal: false,
      checkout_number: 1,
      total_mobile_payments: 0,
      money: {
        bs: {
          pos_batches: [],
        },
      },
    },
  });

  const [isLoading, setIsLoading] = useState(false);
  const router = useBranchRouter();

  // Refresca la lista local y el documento del turno (total_expenses /
  // total_mobile_payments / money.bs.mobile), que este formulario lee de
  // `data` al popular sus valores por defecto.
  const handleExpenseChanged = () => {
    refetchExpenses();
    refetchShift();
  };
  const handleMobilePaymentChanged = () => {
    refetchMobilePayments();
    refetchShift();
  };

  const handlePreSubmit: SubmitHandler<RegisterBalanceInput> = async (data) => {
    setPendingData(data);
    onOpen();
    return;
  };

  console.log(errors);

  const onSubmit = async () => {
    if (!pendingData || !data) return;

    console.log(pendingData);

    onClose();
    setIsLoading(true);

    const res = await updateRegisterBalance(data.id, {
      ...pendingData,
      status: "CHECKED",
    });

    setIsLoading(false);

    if (!res.success) {
      return toast.error(res.message);
    }

    toast.success(res.message);
    return router.push("/dashboard/cuadre-de-cajas");
  };

  const totalMobilePayments = mobilePayments.reduce(
    (acc, item) => acc + item.amount,
    0,
  );

  useEffect(() => {
    if (!docIsLoading && data && !mobilePaymentsLoading) {
      let newData = { ...data };

      if (newData.money) {
        newData.money.bs.pos_system =
          newData.money.bs.pos_system || newData.money.bs.pos;

        newData.money.bs.mobile = totalMobilePayments;
        newData.money.bs.mobile_system =
          newData.money.bs.mobile_system || totalMobilePayments;
      }

      reset(newData);
      // populate form values on start
    }
  }, [docIsLoading, mobilePaymentsLoading, totalMobilePayments, data]);

  const isFiscal = watch("is_fiscal");

  const usd1 =
    Number(watch("money.usd.rate1")) * Number(watch("money.usd.cash1"));
  const usd2 =
    Number(watch("money.usd.rate2")) * Number(watch("money.usd.cash2"));
  const usd3 =
    Number(watch("money.usd.rate3")) * Number(watch("money.usd.cash3"));

  const posBatches = watch("money.bs.pos_batches") || [];

  const isCompoundLoading =
    mobilePaymentsLoading || docIsLoading || expensesLoading;

  return (
    <main className="flex gap-5 h-full">
      {/* CHART SECTION */}
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4">
        <CardTitle Icon={IconCashRegister} title="Revisar un cuadre de caja" />
        {data?.id && shiftHasCamera(data) ? (
          <div className="max-w-xl w-full mx-auto">
            <ShiftVideo balanceId={data.id} />
          </div>
        ) : null}

        <div className="w-full overflow-y-auto h-full flex justify-center">
          <Form
            onSubmit={handleSubmit(handlePreSubmit)}
            className="max-w-xl w-full h-fit"
          >
            {/* Confirmation Modal */}
            <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
              <ModalContent>
                {(onClose) => (
                  <>
                    <ModalHeader className="flex flex-col gap-1">
                      ¿Confirmar el cierre de caja?
                    </ModalHeader>
                    <ModalBody>
                      <p className="text-sm text-soft-light font-light">
                        Esta acción no se puede deshacer
                      </p>
                    </ModalBody>
                    <ModalFooter>
                      <Button color="danger" variant="light" onPress={onClose}>
                        Cerrar
                      </Button>
                      <Button color="primary" onPress={onSubmit}>
                        Confirmar cierre
                      </Button>
                    </ModalFooter>
                  </>
                )}
              </ModalContent>
            </Modal>

            <div className="flex flex-col gap-0 items-center w-full">
              <h2 className="text-2xl text-center w-full font-semibold">
                Completa el formulario
              </h2>
              <p className="text-sm text-soft-light">
                {isCompoundLoading
                  ? `...`
                  : `${dateToString(data?.created_at, "DD/MM/YYYY")}
                   - 
                  ${data?.id}`}
              </p>
            </div>

            {!isCompoundLoading ? (
              !data ? (
                <div className="w-full flex justify-center py-20 items-center">
                  <EmptyState
                    title="Este registro no existe"
                    actionContent={
                      <Button
                        variant="light"
                        startContent={<IconArrowNarrowLeft />}
                      >
                        Volver a los cuadres de caja
                      </Button>
                    }
                  />
                </div>
              ) : (
                <>
                  <InputGroupSection title="Datos de la caja">
                    <div className="flex items-center gap-2 h-12 w-full">
                      <Input
                        label="Cajero"
                        variant="bordered"
                        size="sm"
                        classNames={{
                          base: "h-full w-full",
                          inputWrapper: "h-full",
                        }}
                        isDisabled
                        radius="lg"
                        value={`${data.user_snapshot.name} ${data.user_snapshot.last_name}`}
                      />

                      <Input
                        aria-label="Número de caja"
                        isDisabled
                        label="Caja"
                        classNames={{
                          base: "h-full w-full",
                          inputWrapper: "h-full",
                        }}
                        value={watch("checkout_number").toString()}
                        startContent={
                          <p className="font-medium text-sm text-stone-300 min-w-max">
                            Número
                          </p>
                        }
                        disabled
                        variant="bordered"
                        size="sm"
                        radius="lg"
                        isInvalid={Boolean(errors.checkout_number?.message)}
                        errorMessage={errors.checkout_number?.message}
                        {...register("checkout_number")}
                      />
                      {/* <div className="flex-1 flex h-full gap-1">
                        <Button
                          variant="faded"
                          type="button"
                          onPress={(_) => setValue("checkout_number", 1)}
                          className="bg-light/10 h-full flex-1"
                          isIconOnly
                        >
                          #1
                        </Button>
                        <Button
                          variant="faded"
                          type="button"
                          onPress={(_) => setValue("checkout_number", 2)}
                          className="bg-light/10 h-full flex-1"
                          isIconOnly
                        >
                          #2
                        </Button>
                        <Button
                          variant="faded"
                          type="button"
                          onPress={(_) => setValue("checkout_number", 3)}
                          className="bg-light/10 h-full flex-1"
                          isIconOnly
                        >
                          #3
                        </Button>
                        <Button
                          variant="faded"
                          type="button"
                          onPress={(_) => setValue("checkout_number", 4)}
                          className="bg-light/10 h-full flex-1"
                          isIconOnly
                        >
                          #4
                        </Button>
                        <Button
                          variant="faded"
                          type="button"
                          onPress={(_) => setValue("checkout_number", 5)}
                          className="bg-light/10 h-full flex-1"
                          isIconOnly
                        >
                          #5
                        </Button>
                      </div> */}
                    </div>

                    <div className="flex gap-4">
                      <Switch
                        isSelected={watch("is_fiscal")}
                        onValueChange={(value) => setValue("is_fiscal", value)}
                        className="w-full"
                      >
                        ¿Es fiscal?
                      </Switch>

                      <FormattedNumberInput
                        control={control}
                        name={"z_report_number"}
                        placeholder={"Número de reporte Z"}
                      />

                      {/* <Input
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
                      /> */}
                    </div>
                  </InputGroupSection>

                  <div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col">
                    <InputGroupSection title="Dólares">
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.rate1"}
                          placeholder={"Tasa 1"}
                        />
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.cash1"}
                          placeholder={"Efectivo 1"}
                        />

                        <Input
                          aria-label="Dólares 1"
                          type="text"
                          classNames={{
                            base: "w-full",
                            inputWrapper: "h-12",
                          }}
                          startContent={
                            <p className="font-medium text-stone-300">COP</p>
                          }
                          value={moneyFormatter.format(usd1)}
                          isDisabled
                          placeholder="Conversión"
                          variant="faded"
                          size="md"
                          radius="lg"
                        />
                      </div>
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.rate2"}
                          placeholder={"Tasa 2"}
                        />
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.cash2"}
                          placeholder={"Efectivo 2"}
                        />

                        <Input
                          aria-label="Dólares 2"
                          type="text"
                          classNames={{
                            base: "w-full",
                            inputWrapper: "h-12",
                          }}
                          startContent={
                            <p className="font-medium text-stone-300">COP</p>
                          }
                          value={moneyFormatter.format(usd2)}
                          isDisabled
                          placeholder="Conversión"
                          variant="faded"
                          size="md"
                          radius="lg"
                        />
                      </div>

                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.rate3"}
                          placeholder={"Tasa 3"}
                        />
                        <FormattedNumberInput
                          control={control}
                          name={"money.usd.cash3"}
                          placeholder={"Efectivo 3"}
                        />

                        <Input
                          aria-label="Dólares 3"
                          type="text"
                          classNames={{
                            base: "w-full",
                            inputWrapper: "h-12",
                          }}
                          startContent={
                            <p className="font-medium text-stone-300">COP</p>
                          }
                          value={moneyFormatter.format(usd3)}
                          isDisabled
                          placeholder="Conversión"
                          variant="faded"
                          size="md"
                          radius="lg"
                        />
                      </div>

                      <Input
                        isDisabled
                        aria-label="Dólares totales en pesos"
                        type="text"
                        classNames={{
                          base: "w-full",
                          inputWrapper: "h-12",
                        }}
                        startContent={
                          <p className="font-medium text-stone-300">COP</p>
                        }
                        value={moneyFormatter.format(usd1 + usd2 + usd3)}
                        placeholder="Dólares totales"
                        variant="bordered"
                        size="md"
                        radius="lg"
                      />
                    </InputGroupSection>

                    <InputGroupSection title="Pesos colombianos">
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name={"money.cop.cash"}
                          placeholder={"Efectivo"}
                        />

                        <FormattedNumberInput
                          control={control}
                          name={"money.cop.system"}
                          placeholder={"Sistema"}
                        />
                      </div>
                      <BaseRecord base={watch("money.cop.base")} count={watch("money.cop.count")} />
                    </InputGroupSection>

                    <InputGroupSection
                      title={`Punto${!posBatches.length ? " (Sin lotes)" : ""}`}
                    >
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          isDisabled
                          control={control}
                          name={"money.bs.pos"}
                          placeholder={"Monto bs"}
                        />

                        <FormattedNumberInput
                          control={control}
                          name={"money.bs.pos_system"}
                          placeholder={"Sistema"}
                        />
                      </div>

                      {puntoDay ? <PuntoDayChip day={puntoDay} /> : null}

                      <div className="flex flex-col gap-1">
                        {posBatches.length
                          ? posBatches.map((batch, i) => (
                              <div
                                key={i}
                                className="w-full bg-light/5 p-2 rounded-xl flex justify-between items-center"
                              >
                                <p className="text-soft-light text-sm">
                                  Lote{" "}
                                  <span className="text-light">
                                    #{batch.batch_number}
                                  </span>
                                </p>
                                <p className="text-sm font-normal text-soft-light">
                                  {moneyFormatter.format(batch.amount)} bs
                                </p>
                              </div>
                            ))
                          : null}
                      </div>
                    </InputGroupSection>

                    {(watch("money.bs.cash_system") ?? 0) > 0 ? (
                      <InputGroupSection title="Bolívares en efectivo (error de cajero)">
                        <div className="flex gap-2">
                          <FormattedNumberInput
                            isDisabled
                            control={control}
                            name={"money.bs.cash_system"}
                            placeholder={"Sistema bs"}
                          />
                          <FormattedNumberInput
                            control={control}
                            name={"money.bs.cash_cop_rate"}
                            placeholder={"Tasa COP por bs"}
                          />
                        </div>
                      </InputGroupSection>
                    ) : null}

                    <InputGroupSection title="Pago móvil">
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          isDisabled
                          control={control}
                          name={"money.bs.mobile"}
                          placeholder={"Monto bs"}
                        />

                        <FormattedNumberInput
                          control={control}
                          name={"money.bs.mobile_system"}
                          placeholder={"Sistema"}
                        />
                      </div>
                    </InputGroupSection>
                  </div>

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
                              editable
                              onUpdate={adminUpdateExpense}
                              onDelete={adminDeleteExpense}
                              onChanged={handleExpenseChanged}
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
                              editable
                              onUpdate={adminUpdateMobilePayment}
                              onDelete={adminDeleteMobilePayment}
                              onChanged={handleMobilePaymentChanged}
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

                  {data.money ? (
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
                                Number(watch("money.bs.pos")),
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
                            $
                            {moneyFormatter.format(Number(data.total_expenses))}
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
                                Number(data.total_expenses),
                            )}
                          </p>
                        </div>
                      </div>
                    </InputGroupSection>
                  ) : null}

                  {data.status !== "OPEN" ? (
                    <Button
                      type="submit"
                      color="primary"
                      className="w-full mt-4"
                      isLoading={isLoading}
                    >
                      Confirmar cierre de caja
                    </Button>
                  ) : null}
                </>
              )
            ) : null}

            {isCompoundLoading ? (
              <div className="w-full flex justify-center">
                <Spinner label="Cargando datos..." />
              </div>
            ) : null}
          </Form>
        </div>
      </section>
    </main>
  );
}
