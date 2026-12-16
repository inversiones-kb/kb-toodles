"use client";

import CardTitle from "@/components/home/CardTitle";

import {
  IconArrowNarrowRight,
  IconCashBanknote,
  IconClock,
  IconDeviceMobile,
  IconPennant,
  IconPrinter,
  IconHours24,
} from "@tabler/icons-react";

import {
  Avatar,
  Button,
  Radio,
  RadioGroup,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  useDisclosure,
} from "@heroui/react";
import Link from "next/link";
import { useAuthStore } from "../../context/AuthProvider";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { RegisterBalance } from "@/validations/registerBalance.validations";
import { where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { auth } from "@/firebaseConfig";
import {
  getCheckoutOccupant,
  getUnclaimedSalesStart,
} from "@/actions/checkout.actions";
import { toast } from "sonner";
import {
  createRegisterBalance,
  openRegisterBalance,
} from "@/services/register-balance.service";
import { formatShiftDateTime } from "@/utils/dateUtils";
import clsx from "clsx";
import { Expense } from "@/validations/expense.validations";
import { MobilePayment } from "@/validations/mobile_payment.validations";
import ExpenseRow from "@/components/cajero/ExpenseRow";
import MobilePaymentRow from "@/components/cajero/MobilePaymentRow";
import { useParams, useRouter } from "next/navigation";
import { logoutUser } from "@/services/auth.service";
import BranchLink from "@/components/general/BranchLink";
import { useBranchRouter } from "@/hooks/useBranchRouter";
import { rolesOf } from "@/types/user.types";
import { EMPLOYEE_SELF_SERVICE } from "@/utils/payroll";
import { BRANCH_CHECKOUT_COUNT, BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay, closeReminderDue } from "@/utils/checkout.utils";
import { useCheckoutStore } from "@/store/useCheckoutStore";

export default function CashierPage() {
  const branch = useParams().branch as BusinessBranch;

  const user = useAuthStore((store) => store.user);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  // The register this computer sits at, saved once on the device (set up by the owner, never chosen by the cashier):
  // undefined = not read yet, null = this computer has none yet.
  const [fixedCaja, setFixedCaja] = useState<number | null | undefined>(undefined);
  const [setupCaja, setSetupCaja] = useState(1);
  const checkoutNumber = fixedCaja ?? 0;
  useEffect(() => {
    const saved = Number(localStorage.getItem(`caja_${branch}`));
    setFixedCaja(saved >= 1 && saved <= (BRANCH_CHECKOUT_COUNT[branch] ?? 5) ? saved : null);
  }, [branch]);
  const saveCaja = () => {
    localStorage.setItem(`caja_${branch}`, String(setupCaja));
    setFixedCaja(setupCaja);
  };
  const router = useBranchRouter();
  const nextRouter = useRouter();
  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const [deleteLoading, setDeleteLoading] = useState<boolean>(false);

  const clearAuth = useAuthStore((state) => state.clearAuth);

  const {
    data: openShifts,
    isLoading: shiftLoading,
    error,
    refetch,
  } = useCollectionQuery<RegisterBalance>(
    "register_balances",
    [where("user_id", "==", user?.uid || ""), where("status", "==", "OPEN")],
    [user?.uid], // 🔥 CRUCIAL: Solo se vuelve a ejecutar si el usuario cambia
  );

  // A soft-deleted shift stays OPEN in the database: never offer to continue it.
  const activeShifts = openShifts.filter(
    (e) => !e.is_deleted && e.branch === branch,
  );

  const { currentShift, setCurrentShift, clearCurrentShift } =
    useCheckoutStore();

  const shift = activeShifts.find(
    (e) => e.checkout_number === currentShift?.checkout_number && e.checkout_number === checkoutNumber,
  );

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
    [shift], // 🔥 CRUCIAL: Solo se vuelve a ejecutar si el usuario cambia
    undefined,
    !!shift, // sin turno abierto no hay nada que consultar (y las reglas negarían la consulta)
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

  // Re-render every minute so the evening reminder shows on a page left open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const openedOn = (s: RegisterBalance) =>
    caracasDay(
      (s.open_at as unknown as { toDate?: () => Date })?.toDate?.() ??
        new Date(s.open_at),
    );
  // A cashier may charge at two registers at once, each from its own computer: today's shift of the other register is that computer's business.
  const forgotten = activeShifts.filter((s) => openedOn(s) < caracasDay(now));
  const closeToday =
    closeReminderDue(branch, now) &&
    activeShifts.some((s) => openedOn(s) === caracasDay(now) && (!fixedCaja || s.checkout_number === fixedCaja));

  const closeShift = (s: RegisterBalance) => {
    setCurrentShift({ shift_id: s.id, checkout_number: s.checkout_number });
    router.push("/cajero/cierre-de-caja");
  };

  const ownsSelected = activeShifts.some(
    (e) => e.checkout_number === checkoutNumber,
  );
  const picking = !!fixedCaja && !shiftLoading && !shift && !ownsSelected;

  // Hints for the selected register. Kept with its register number so a slow
  // answer for a previous selection is never shown.
  const [hint, setHint] = useState<{
    caja: number;
    occupant: string | null;
    salesSince: string | null;
    salesChecked: boolean;
  } | null>(null);
  // Earlier sales of the register: the cashier must say whether they were hers (no default).
  const [salesAnswer, setSalesAnswer] = useState<"mine" | "notmine" | null>(null);

  useEffect(() => {
    if (!picking || !branch) return;
    let stale = false;
    setHint(null);
    setSalesAnswer(null);
    auth.currentUser?.getIdToken().then((token) => Promise.all([
      getCheckoutOccupant(branch, checkoutNumber, token),
      getUnclaimedSalesStart(branch, checkoutNumber, token),
    ]))
      .then(([occupant, sales]) => {
        if (!stale) setHint({ caja: checkoutNumber, occupant, salesSince: sales.from, salesChecked: sales.ok });
      })
      .catch(console.error);
    return () => {
      stale = true;
    };
  }, [picking, branch, checkoutNumber]);

  const currentHint = picking && hint?.caja === checkoutNumber ? hint : null;

  const handleOpenShift = async () => {
    if (!user || !branch) return;
    const existingShift = activeShifts.find(
      (e) => e.checkout_number === checkoutNumber,
    );

    if (existingShift) {
      setCurrentShift({
        shift_id: existingShift.id,
        checkout_number: existingShift.checkout_number,
      });
      return;
    }

    setIsLoading(true);
    const occupant = await getCheckoutOccupant(branch, checkoutNumber, await auth.currentUser?.getIdToken()).catch(
      () => null,
    );
    if (occupant) {
      setIsLoading(false);
      return toast.error(
        `La caja #${checkoutNumber} tiene un turno abierto de ${occupant}. Debe cerrarlo antes.`,
      );
    }
    const hasEarlierSales = Boolean(currentHint?.salesSince);
    if (hasEarlierSales && !salesAnswer) {
      setIsLoading(false);
      return toast.error("Dinos si las ventas anteriores de esta caja fueron tuyas.");
    }
    const openAt =
      salesAnswer === "mine" && currentHint?.salesSince ? new Date(currentHint.salesSince) : undefined;
    const openingSales = hasEarlierSales
      ? { from: currentHint!.salesSince!, mine: salesAnswer === "mine" }
      : currentHint && !currentHint.salesChecked
        ? { unchecked: true }
        : undefined;
    const res = await openRegisterBalance({
      checkout_number: checkoutNumber,
      user_snapshot: {
        id: user.uid,
        name: user.name,
        last_name: user.last_name,
        role: user.role,
      },
      status: "OPEN",
      user_id: user.uid,
      total_expenses: 0,
      total_mobile_payments: 0,
      branch,
    }, openAt, openingSales);
    /* const res = await createUser(data); */

    setIsLoading(false);

    if (!res.success) {
      return toast.error(res.message);
    }

    setCurrentShift({
      shift_id: res.data,
      checkout_number: checkoutNumber,
    });

    toast.success("Turno abierto con éxito");

    refetch();
  };

  const handleLogout = async () => {
    setDeleteLoading(true);
    // 1. Matamos la sesión en el backend (Firebase)
    const result = await logoutUser();

    if (result.success) {
      // 2. Limpiamos la memoria del cliente (Zustand)
      clearAuth();
      clearCurrentShift();

      // 3. Expulsamos al usuario a la pantalla de login
      nextRouter.push(`/${branch}`);
    } else {
      // Aquí podrías disparar un toast de error si falla la red
      return toast.error("No se pudo cerrar sesión");
    }
    setDeleteLoading(false);
  };

  return (
    <main className="h-dvh max-h-full bg-background flex justify-center items-center">
      {EMPLOYEE_SELF_SERVICE && (
      <Button
        as={Link}
        href={`/asistencia/${branch}`}
        variant="flat"
        radius="full"
        size="lg"
        className="fixed bottom-6 right-6 z-20 border border-soft-light/10 bg-layer-2 font-medium text-light shadow-[0px_8px_12px_#12121255]"
        startContent={<IconHours24 size={22} />}
      >
        Marcar asistencia
      </Button>
      )}
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalContent>
          <ModalHeader>¿Cerrar sesión?</ModalHeader>
          <ModalBody>
            <p>Volverás a la pantalla de iniciar sesión</p>
          </ModalBody>
          <ModalFooter>
            <Button
              variant="light"
              onPress={onClose}
              isDisabled={deleteLoading}
            >
              Cancelar
            </Button>
            <Button color="danger" onPress={handleLogout} isLoading={isLoading}>
              Sí, salir
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <section className="w-full max-w-lg p-3 gap-6 rounded-3xl overflow-y-hidden h-fit bg-layer-2 flex flex-col justify-center max-h-[90%]">
        <CardTitle title="Herramientas para cajeros" backButton={false} />

        <div className="flex justify-between">
          <div className="flex items-center gap-2">
            <Avatar
              showFallback
              fallback={`${user?.name[0]}${user?.last_name[0]}`}
            />

            <p>
              {user?.name} {user?.last_name}
            </p>
          </div>

          <div className="flex gap-2">
            {user && rolesOf(user).includes("STORE_ADMIN") && (
              <Button as={Link} href={`/${branch}/dashboard/nomina/dia`} variant="flat">
                Nómina
              </Button>
            )}
            <Button color="danger" variant="flat" onPress={onOpen}>
              Salir
            </Button>
          </div>
        </div>

        {forgotten.map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between gap-3 rounded-xl bg-warning/10 p-3"
          >
            <p className="text-sm text-warning">
              Tienes un turno sin cerrar del {openedOn(s).split("-").reverse().slice(0, 2).join("-")} (caja #{s.checkout_number}).
            </p>
            <Button size="sm" color="warning" variant="flat" onPress={() => closeShift(s)}>
              Cerrarlo
            </Button>
          </div>
        ))}

        {closeToday ? (
          <p className="text-sm text-warning rounded-xl bg-warning/10 p-3">
            Recuerda cerrar tu turno antes de apagar el computador.
          </p>
        ) : null}

        {shiftLoading ? <Spinner label="Cargando turno" /> : null}

        {fixedCaja === null ? (
          <div className="flex flex-col gap-3">
            <p>¿En qué caja está este computador?</p>
            <div className="flex-1 flex h-full gap-2">
              {new Array(BRANCH_CHECKOUT_COUNT[branch] ?? 5).fill("").map((_, i) => (
                <Button
                  key={i}
                  variant="faded"
                  type="button"
                  onPress={() => setSetupCaja(i + 1)}
                  className={clsx(["bg-light/10 py-7 flex-1", { "outline-primary outline-1 bg-primary/20": setupCaja === i + 1 }])}
                  isIconOnly
                >
                  #{i + 1}
                </Button>
              ))}
            </div>
            <p className="text-sm text-warning">Se guarda en este computador y no se puede cambiar desde aquí.</p>
            <Button color="primary" onPress={saveCaja}>
              Guardar: este computador es la caja #{setupCaja}
            </Button>
          </div>
        ) : null}

        {fixedCaja && !shiftLoading ? (
          shift ? (
            <>
              <div className="flex justify-between">
                <div className="flex gap-1 items-center">
                  <IconClock size={20} />
                  <p className="text-sm">
                    {formatShiftDateTime(shift.open_at)}
                  </p>
                  <IconArrowNarrowRight size={20} />
                  <p className="text-sm">
                    {formatShiftDateTime(shift.closed_at)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <p className="">Caja #{shift.checkout_number}</p>
                </div>
              </div>

              {/*  <div className="flex flex-row gap-4 items-stretch">
                <Button
                  as={BranchLink}
                  href="/cajero/nuevo-gasto"
                  className="flex flex-col p-3 items-start rounded-xl bg-layer-3 flex-1"
                >
                  <IconCashBanknote className="min-w-12 min-h-12" />
                  <p className="text-light w-full whitespace-break-spaces">
                    Registrar nuevo gasto
                  </p>
                </Button>

                <Button
                  as={BranchLink}
                  href="/cajero/nuevo-gasto"
                  className="flex flex-col p-3 items-start rounded-xl bg-layer-3 flex-1"
                >
                  <IconDeviceMobile className="min-w-12 min-h-12" />
                  <p className="text-light w-full whitespace-break-spaces">
                    Registrar nuevo pago móvil
                  </p>
                </Button>

                <Button
                  as={BranchLink}
                  href="/cajero/cierre-de-caja"
                  className="flex flex-col p-3 items-start rounded-xl bg-layer-3 flex-1"
                >
                  <IconPrinter className="min-w-12 min-h-12" />
                  <p className="text-light w-full whitespace-break-spaces">
                    Cerrar caja
                  </p>
                </Button>
              </div> */}

              <div className="flex flex-row gap-4 items-stretch">
                <BranchLink
                  href="/cajero/nuevo-gasto"
                  className="flex flex-col p-3 items-center justify-center text-center rounded-xl bg-layer-3 flex-1 text-sm gap-2 leading-tight hover:brightness-110 active:scale-95 transition-all"
                >
                  <IconCashBanknote size={40} />
                  Registrar nuevo gasto
                </BranchLink>

                <BranchLink
                  href="/cajero/nuevo-pago-movil"
                  className="flex flex-col p-3 items-center justify-center text-center rounded-xl bg-layer-3 flex-1 text-sm gap-2 leading-tight hover:brightness-110 active:scale-95 transition-all"
                >
                  <IconDeviceMobile size={40} />
                  Registrar nuevo pago móvil
                </BranchLink>

                <BranchLink
                  href="/cajero/cierre-de-caja"
                  className="flex flex-col p-3 items-center justify-center text-center rounded-xl bg-layer-3 flex-1 text-sm gap-2 leading-tight hover:brightness-110 active:scale-95 transition-all"
                >
                  <IconPrinter size={40} />
                  Cerrar caja
                </BranchLink>
              </div>

              <div className="flex flex-col flex-1 gap-2 max-h-full overflow-y-auto">
                <header className="w-full sticky top-0 bg-layer-2 pb-2">
                  <h6 className="text-sm text-soft-light">
                    Datos de los gastos
                  </h6>
                </header>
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
                    <p className="text-sm text-soft-light font-light text-center pb-2">
                      No hay gastos registrados
                    </p>
                  )
                ) : null}

                <header className="w-full sticky top-0 bg-layer-2 pb-2 pt-2">
                  <h6 className="text-sm text-soft-light">
                    Datos de los pagos móvil
                  </h6>
                </header>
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
                    <p className="text-sm text-soft-light font-light text-center pb-2">
                      No hay pagos móvil registrados
                    </p>
                  )
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-3">
              {currentHint?.occupant ? (
                <p className="text-sm text-warning">
                  La caja #{checkoutNumber} tiene un turno abierto de{" "}
                  {currentHint.occupant}. Debe cerrarlo antes de que abras el tuyo.
                </p>
              ) : currentHint?.salesSince ? (
                <RadioGroup size="sm" value={salesAnswer ?? ""} onValueChange={(v) => setSalesAnswer(v as "mine" | "notmine")}>
                  <p className="text-sm text-warning">
                    Esta caja ya vendió desde las{" "}
                    {new Date(currentHint.salesSince).toLocaleTimeString("es-VE", {
                      timeZone: "America/Caracas",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    sin ningún turno abierto. ¿Esas ventas fueron tuyas?
                  </p>
                  <Radio value="mine">Sí, son mías: mi turno empieza a esa hora</Radio>
                  <Radio value="notmine">No son mías: avisar al administrador</Radio>
                </RadioGroup>
              ) : currentHint && !currentHint.salesChecked ? (
                <p className="text-sm text-soft-light">
                  No pudimos revisar si esta caja ya vendió hoy. Puedes abrir el turno; el administrador lo revisará.
                </p>
              ) : null}
              <Button
                type="button"
                className="flex flex-col p-3 items-center rounded-xl bg-layer-3 h-fit"
                onPress={handleOpenShift}
                isLoading={isLoading}
              >
                {!isLoading ? (
                  <IconPennant className="min-w-12 min-h-12" />
                ) : null}
                <p className="text-light">
                  {activeShifts.find(
                    (e) => e.checkout_number === checkoutNumber,
                  )
                    ? "Continuar turno"
                    : "Abrir turno"}{" "}
                  en la caja #{checkoutNumber}
                </p>
              </Button>
            </div>
          )
        ) : null}
      </section>
    </main>
  );
}
