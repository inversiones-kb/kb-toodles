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
  IconArrowNarrowRight,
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
import QuickExpenseModal from "@/components/cajero/QuickExpenseModal";
import QuickMobilePaymentModal from "@/components/cajero/QuickMobilePaymentModal";
import CashCounter, { BasePlan } from "@/components/cajero/CashCounter";
import { baseStatus, baseTotal, countTotal, EMPTY_BASE, EMPTY_COUNT, type BaseCount } from "@/utils/cash-base";

// Firestore hands back a Timestamp where the type says Date.
const toDate = (value: unknown): Date =>
  (value as { toDate?: () => Date })?.toDate?.() ?? new Date(value as Date);

const STEPS = ["Cuenta el efectivo", "Qué dejar y qué apartar", "Dólares", "Punto", "Pagos móviles y gastos", "Revisar y cerrar"];

function StepBar({ step }: { step: number }) {
  return (
    <div className="mb-4 flex w-full flex-col gap-2" role="status">
      <div className="flex gap-1">
        {STEPS.map((name, i) => (
          <span key={name} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-soft-light/30"}`} />
        ))}
      </div>
      <h2 className="text-xl font-semibold">
        Paso {step + 1} de {STEPS.length}: {STEPS[step]}
      </h2>
    </div>
  );
}

// A list that failed to load must not look like an empty list: the cashier could register things twice.
function ListError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-danger/15 p-3 text-danger">
      <p className="text-sm font-semibold">No se pudieron cargar {what}.</p>
      <Button size="sm" color="danger" variant="flat" onPress={onRetry}>
        Reintentar
      </Button>
    </div>
  );
}

// A broken draft must never block the screen.
const parseDraft = (draft: string | null) => {
  try {
    return draft ? JSON.parse(draft) : null;
  } catch {
    return null;
  }
};

// `sandbox`: an admin tries the screen with a made-up shift: nothing is read from or written to the shifts.
const sandboxShift = (branch: BusinessBranch) =>
  ({ id: "sandbox", checkout_number: 1, status: "OPEN", open_at: new Date(), branch }) as unknown as RegisterBalance;

export default function CloseForm({ sandbox = false }: { sandbox?: boolean }) {
  const user = useAuthStore((store) => store.user);
  const branch = useParams().branch as BusinessBranch;

  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const [pendingData, setPendingData] = useState<RegisterBalanceInput | null>(
    null,
  );
  // undefined = still asking ADN, null = could not check.
  const [warnings, setWarnings] = useState<string[] | null | undefined>();

  const { currentShift } = useCheckoutStore();

  const { data: fetchedShift, isLoading: fetchedLoading, error: shiftError, refetch: refetchShift } = useDoc<RegisterBalance>(
    "register_balances",
    sandbox ? undefined : currentShift?.shift_id,
  );
  const [fakeShift] = useState(() => sandboxShift(branch));
  const shift = sandbox ? fakeShift : fetchedShift;
  const shiftLoading = sandbox ? false : fetchedLoading;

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
    error: expensesError,
    refetch: refetchExpenses,
  } = useCollectionQuery<Expense>(
    "expenses",
    [
      where("shift_id", "==", shift ? shift.id : ""),
      where("is_deleted", "==", false),
    ],
    [shift],
    undefined,
    !!shift && !sandbox,
  );

  const {
    data: mobilePayments,
    isLoading: mobilePaymentsLoading,
    error: mobilePaymentsError,
    refetch: refetchMobilePayments,
  } = useCollectionQuery<MobilePayment>(
    "mobile_payments",
    [
      where("shift_id", "==", shift ? shift.id : ""),
      where("is_deleted", "==", false),
    ],
    [shift],
    undefined,
    !!shift && !sandbox,
  );

  const {
    register,
    setValue,
    control,
    reset,
    watch,
    handleSubmit,
    trigger,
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
          pos_batches: [{ batch_number: 0, amount: 0 }], // one lote ready to fill; "No hubo cobros" empties it
        },
        cop: { cash: 0, system: 0, base: EMPTY_BASE, count: EMPTY_COUNT },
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
    replace,
  } = useFieldArray({
    control,
    name: "money.bs.pos_batches", // La ruta exacta en tu Zod schema
  });

  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [placed, setPlaced] = useState(false); // step 2: she did put the base pieces back
  const expenseModal = useDisclosure();
  const mobileModal = useDisclosure();
  const STEP_FIELDS = [
    [],
    [],
    ["money.usd.rate1", "money.usd.cash1", "money.usd.rate2", "money.usd.cash2", "money.usd.rate3", "money.usd.cash3"],
    ["money.bs.pos_batches"],
    [],
  ] as const;
  const noUsd = (["rate1", "cash1", "rate2", "cash2", "rate3", "cash3"] as const).every(
    (k) => !Number(watch(`money.usd.${k}`)),
  );
  const noPos = !(watch("money.bs.pos_batches") || []).some((b) => Number(b.amount));
  const noDollars = () => {
    (["rate1", "cash1", "rate2", "cash2", "rate3", "cash3"] as const).forEach((k) => setValue(`money.usd.${k}`, 0));
    void goNext();
  };
  const noPunto = () => {
    replace([]);
    setStep((n) => n + 1);
    formContainerRef.current?.scrollTo({ top: 0 });
  };
  const review = (e?: React.BaseSyntheticEvent) =>
    handleSubmit(handlePreSubmit, () => {
      toast.error("Hay un dato inválido: revisa los pasos anteriores.");
      setStep(0);
    })(e);
  const goNext = async () => {
    if (step === 0 && !countTotal(watch("money.cop.count") as BaseCount)) {
      return void toast.error("Escribe cuántas piezas tienes de cada una.");
    }
    if (step === 1 && !placed) return void toast.error("Devuelve las piezas a la gaveta y marca la casilla.");
    if (step === 4 && !sandbox) {
      if (expensesLoading || mobilePaymentsLoading) return void toast.error("Espera un momento: todavía se cargan los gastos y pagos móviles.");
      if (expensesError || mobilePaymentsError)
        return void toast.error("No se pudieron cargar los gastos o pagos móviles. Toca «Reintentar» antes de seguir.");
    }
    if (step === 3) {
      // A lote left blank is not a lote.
      const kept = (watch("money.bs.pos_batches") || []).filter((b) => Number(b.amount) || Number(b.batch_number));
      replace(kept);
    }
    if (!(await trigger([...STEP_FIELDS[step]]))) return;
    if (step === 0) setPlaced(false); // the count may have changed: she confirms again
    setStep((n) => Math.min(n + 1, STEPS.length - 1));
    formContainerRef.current?.scrollTo({ top: 0 });
  };
  const router = useBranchRouter();
  const formContainerRef = useRef<HTMLDivElement>(null);
  useFocusNextFieldOnEnter(formContainerRef);

  const handlePreSubmit: SubmitHandler<RegisterBalanceInput> = async (data) => {
    if (!shift) return;
    setPendingData(data);
    setWarnings(undefined);
    onOpen();
    if (sandbox) return setWarnings([]);
    // Kept so leaving to add a missing payment or expense does not lose the count.
    try {
      sessionStorage.setItem(`close-${shift.id}`, JSON.stringify(data.money));
    } catch {
      // private mode or full storage: the draft is only a convenience
    }
    const own = { pos: bsPosTotal, mobile: totalMobilePayments };
    // ADN may be slow or down: after 20 s the cashier is told it could not be checked and may close anyway.
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000));
    const result = await Promise.race([
      auth.currentUser?.getIdToken().then((token) => getCloseWarnings(shift.id, own, token)) ?? null,
      timeout,
    ]).catch(() => null);
    setWarnings(result ?? null);
  };

  const onSubmit = async () => {
    if (!pendingData || !shift) return;
    if (sandbox) {
      sessionStorage.removeItem(`close-${shift.id}`);
      toast.success("Prueba: no se guardó nada.");
      return onClose();
    }

    if (!user) return toast.error("No estás autenticado");
    setIsLoading(true);

    let res: Awaited<ReturnType<typeof updateRegisterBalance>>;
    try {
      const stamped = await getClosingTime(shift.id, await auth.currentUser?.getIdToken()).catch(() => null);
      res = await updateRegisterBalance(shift.id, {
        // Fallback keeps the close on the opening day even if the lookup fails.
        closed_at: stamped ? new Date(stamped) : closingTime(toDate(shift.open_at), new Date()),
        money: pendingData.money,
        z_report_number: pendingData.z_report_number,
        is_fiscal: pendingData.is_fiscal,
        status: pendingData.status,
      });
    } catch {
      res = { success: false, message: "No se pudo guardar el cierre. Revisa tu conexión e inténtalo otra vez." } as typeof res;
    } finally {
      setIsLoading(false);
    }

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
        money: parseDraft(draft) ?? {
          bs: {
            mobile: 0,
            mobile_system: 0,
            pos_system: 0,
            pos: 0,
            pos_batches: [{ batch_number: 0, amount: 0 }], // one lote ready to fill; "No hubo cobros" empties it
          },
          cop: { system: 0, cash: 0, base: EMPTY_BASE, count: EMPTY_COUNT },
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
  }, [expensesLoading, mobilePaymentsLoading, totalExpenses, totalMobilePayments]);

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
      {sandbox && (
        <div className="fixed inset-x-0 top-0 z-50 bg-warning px-4 py-2 text-center font-semibold text-black">
          MODO PRUEBA: turno falso, no se guarda nada ni se compara con ADN.
        </div>
      )}
      <section className="w-full h-fit max-h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4 max-w-2xl">
        <CardTitle
          Icon={IconCashRegister}
          title={`Cerrar caja ${shift ? shift.checkout_number : "..."}`}
          backButton={true}
        />

        <div
          className="w-full overflow-y-auto h-full flex justify-center p-3 pb-4"
          ref={formContainerRef}
        >
          <Form
            onSubmit={(e) => {
              if (e.target !== e.currentTarget) return; // only this form's own submit, never a modal's
              // Enter inside a step goes to the next one; only the last step closes.
              if (step < STEPS.length - 1) {
                e.preventDefault();
                return void goNext();
              }
              return review(e);
            }}
            className="w-full h-fit"
          >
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
                          isFiscal={pendingData.is_fiscal}
                          zReport={pendingData.z_report_number}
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
              shift && (sandbox || shift.status === "OPEN") ? (
                <>
                  <StepBar step={step} />
                  {step === 0 && (<div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col"><CashCounter control={control} setValue={setValue} count={watch("money.cop.count")} />

                    </div>)}
                  {step === 1 && (<div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col"><BasePlan count={watch("money.cop.count")} placed={placed} onPlaced={setPlaced} /></div>)}
                  {step === 2 && (<div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col"><InputGroupSection title="Dólares">
                      <p className="text-sm text-soft-light">
                        Escribe la tasa a la que los recibiste y cuántos dólares son. Si recibiste dólares a
                        distintas tasas, usa una fila por cada tasa.
                      </p>
                      {noUsd && (
                        <Button variant="flat" color="success" onPress={noDollars}>
                          No recibí dólares
                        </Button>
                      )}
                        <p className="text-sm font-semibold">Tasa baja</p>
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate1"
                          placeholder="Tasa del dólar"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash1"
                          placeholder="Cuántos dólares"
                        />
                      </div>
                        <p className="text-sm font-semibold">Tasa media</p>
                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate2"
                          placeholder="Tasa del dólar"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash2"
                          placeholder="Cuántos dólares"
                        />
                      </div>

                        <p className="text-sm font-semibold">Tasa alta</p>

                      <div className="flex gap-2">
                        <FormattedNumberInput
                          control={control}
                          name="money.usd.rate3"
                          placeholder="Tasa del dólar"
                        />

                        <FormattedNumberInput
                          control={control}
                          name="money.usd.cash3"
                          placeholder="Cuántos dólares"
                        />
                      </div>
                    </InputGroupSection>

                    </div>)}
                  {step === 3 && (<div className="bg-layer-3 w-full gap-2 rounded-xl p-3 flex flex-col"><InputGroupSection title="Punto">
                      <p className="text-sm text-soft-light">
                        Escribe el número y el total en Bs de cada lote que cerraste en el punto.
                      </p>
                      {noPos && (
                        <Button variant="flat" color="success" onPress={noPunto}>
                          No hubo cobros con punto
                        </Button>
                      )}
                      {posBatchesFields.map((field, index) => (
                        <div key={field.id} className="flex items-start gap-2">
                          {/* Input para el Número de Lote */}
                          <div className="flex-1">
                            <FormattedNumberInput
                              control={control}
                              name={`money.bs.pos_batches.${index}.batch_number`}
                              placeholder={`Número del lote ${index + 1}`}
                            />
                          </div>

                          {/* Input para el Monto */}
                          <div className="flex-1">
                            <FormattedNumberInput
                              control={control}
                              name={`money.bs.pos_batches.${index}.amount`}
                              placeholder={"Total del lote en Bs"}
                            />
                          </div>

                          <Button
                            isIconOnly
                            color="danger"
                            variant="flat"
                            className="h-12 w-12 min-w-12"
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
                  </div>)}
                  {step === 4 && (
                    <>
                      <p className="w-full rounded-xl bg-primary/10 px-3 py-2 text-sm">
                        Revisa que estén todos. Si falta alguno, anótalo aquí mismo.
                      </p>

                      <section className="flex w-full flex-col gap-2 rounded-xl bg-layer-3 p-3">
                        <h3 className="text-lg font-semibold">
                          Gastos <span className="text-soft-light">({expenses.length})</span>
                        </h3>
                        {expensesLoading ? <Spinner label="Cargando gastos..." /> : null}
                        {expensesError ? (
                          <ListError what="los gastos" onRetry={refetchExpenses} />
                        ) : !expensesLoading && expenses ? (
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
                            <p className="text-sm text-soft-light">No hay gastos anotados.</p>
                          )
                        ) : null}
                        <Button variant="flat" startContent={<IconPlus size={18} />} onPress={expenseModal.onOpen}>
                          Anotar un gasto que faltaba
                        </Button>
                      </section>

                      <section className="flex w-full flex-col gap-2 rounded-xl bg-layer-3 p-3">
                        <h3 className="text-lg font-semibold">
                          Pagos móviles <span className="text-soft-light">({mobilePayments.length})</span>
                        </h3>
                        {mobilePaymentsLoading ? <Spinner label="Cargando pagos móviles..." /> : null}
                        {mobilePaymentsError ? (
                          <ListError what="los pagos móviles" onRetry={refetchMobilePayments} />
                        ) : !mobilePaymentsLoading && mobilePayments ? (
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
                            <p className="text-sm text-soft-light">No hay pagos móviles anotados.</p>
                          )
                        ) : null}
                        <Button variant="flat" startContent={<IconPlus size={18} />} onPress={mobileModal.onOpen}>
                          Anotar un pago móvil que faltaba
                        </Button>
                      </section>
                    </>
                  )}
                  {step === 5 && (<><InputGroupSection title="Resumen de caja">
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
                  </InputGroupSection></>)}
                  <div className="mt-4 flex w-full gap-3">
                    {step > 0 && (
                      <Button variant="flat" className="flex-1" startContent={<IconArrowNarrowLeft />} onPress={() => setStep(step - 1)}>
                        Atrás
                      </Button>
                    )}
                    {step < STEPS.length - 1 ? (
                      <Button color="primary" className="flex-1" endContent={<IconArrowNarrowRight />} isDisabled={step === 1 && !placed} onPress={goNext}>
                        Siguiente
                      </Button>
                    ) : (
                      // Not a "submit" button: the same tap that pressed "Siguiente" must never land on it and open the confirmation.
                      <Button type="button" color="primary" className="flex-1" isLoading={isLoading} onPress={() => void review()}>
                        Revisar y cerrar
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <EmptyState
                  title={shiftError ?? "No hay un turno abierto"}
                  actionContent={
                    <div className="flex gap-2">
                      {shiftError && (
                        <Button color="primary" onPress={refetchShift}>
                          Reintentar
                        </Button>
                      )}
                      <Button as={BranchLink} href="/cajero" startContent={<IconArrowNarrowLeft />}>
                        Volver
                      </Button>
                    </div>
                  }
                />
              )
            ) : null}
          </Form>
          {shift && (
            <>
                      <QuickExpenseModal
                        isOpen={expenseModal.isOpen}
                        onOpenChange={expenseModal.onOpenChange}
                        shiftId={shift.id}
                        checkoutNumber={shift.checkout_number}
                        branch={branch}
                        userId={user?.uid ?? ""}
                        sandbox={sandbox}
                        onSaved={refetchExpenses}
                      />
                      <QuickMobilePaymentModal
                        isOpen={mobileModal.isOpen}
                        onOpenChange={mobileModal.onOpenChange}
                        shiftId={shift.id}
                        checkoutNumber={shift.checkout_number}
                        branch={branch}
                        userId={user?.uid ?? ""}
                        sandbox={sandbox}
                        onSaved={refetchMobilePayments}
                      />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
