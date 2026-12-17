"use client";

import CardTitle from "@/components/home/CardTitle";
import {
  IconEdit,
  IconEyeCheck,
  IconPlus,
  IconTrash,
  IconUserDollar,
  IconVideo,
} from "@tabler/icons-react";
import { getLocalTimeZone, today } from "@internationalized/date";
import { useCallback, useEffect, useMemo, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { DynamicTable } from "@/components/ui/table/DynamicTable";
import { dateToString } from "@/utils/dateUtils";
import { defaultCellValue } from "@/utils/table.utils";
import EmployeeTableToolbar, {
  EmployeeFilters,
} from "@/components/employee/EmployeeTableToolbar";
import useRegisterBalances from "@/hooks/registerBalance/useRegisterBalances";
import { RegisterBalance } from "@/validations/registerBalance.validations";
import { moneyFormatter, numberFormatter } from "@/utils/formatters";
import { Button, PressEvent, Switch } from "@heroui/react";
import Link from "next/link";
import clsx from "clsx";
import FloatingActionButton from "@/components/general/FloatingActionButton";
import {
  REGISTER_BALANCE_STATUS_MAP,
  REGISTER_BALANCE_STATUSES,
} from "@/types/registerBalance.types";
import RegisterBalanceToolbar, {
  RegisterBalanceFilters,
} from "@/components/registerBalances/RegisterBalanceTableToolbar";
import { deleteDoc, orderBy, QueryConstraint, where } from "firebase/firestore";
import { toast } from "sonner";
import {
  hardDeleteRegisterBalance,
  softDeleteRegisterBalance,
} from "@/services/register-balance.service";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import BranchLink from "@/components/general/BranchLink";
import { useParams } from "next/navigation";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { BaseTableProps } from "@/components/ui/table/BaseTable";
import { computeRegisterBalanceDiff } from "@/utils/reconciliation.utils";
import ShiftVideoModal from "@/components/registerBalances/ShiftVideoModal";
import ShiftExpensesPopover from "@/components/registerBalances/ShiftExpensesPopover";
import { shiftHasCamera } from "@/utils/clips";
import { timeAmPm } from "@/utils/clock";

// Store clock (Caracas): "16/12/26" and "1:50 pm – 8:10 pm"; an open shift has no end yet
const shortDay = (v: unknown) =>
  new Intl.DateTimeFormat("es-VE", { timeZone: "America/Caracas", day: "2-digit", month: "2-digit", year: "2-digit" }).format(
    (v as { toDate?: () => Date })?.toDate?.() ?? new Date(v as string),
  );
const shiftHours = (b: RegisterBalance) =>
  !b.open_at ? "--" : timeAmPm(b.open_at) + " – " + (b.closed_at && b.status !== "OPEN" ? timeAmPm(b.closed_at) : "abierto");

export default function RegisterBalancesPage() {
  const branch = useParams().branch as keyof typeof BUSINESS_BRANCH_MAP;
  const [videoFor, setVideoFor] = useState<string | null>(null);
  // the large-expense notification opens here with ?gasto=<id>: straight to that expense's video
  const [expenseVideo, setExpenseVideo] = useState<string | null>(null);
  useEffect(() => {
    setExpenseVideo(new URLSearchParams(window.location.search).get("gasto"));
  }, []);
  // shifts that already have a saved video (a small mark on their video button)
  const [withVideo, setWithVideo] = useState<Set<string>>(new Set());
  const loadWithVideo = useCallback(async () => {
    try {
      const j = await (await authFetch(`/api/clips?branch=${branch}`)).json();
      if (j.success) setWithVideo(new Set<string>(j.ids));
    } catch {
      /* the mark is a hint: without it the button still works */
    }
  }, [branch]);
  useEffect(() => {
    loadWithVideo();
  }, [loadWithVideo]);
  // adjustment periods (catch-up shifts closed as they were) stay out of sight unless asked for
  const [showAdjustments, setShowAdjustments] = useState(false);

  const [filters, setFilters] = useState<RegisterBalanceFilters>({
    search: "",
    status: "PENDING",
    checkout_number: undefined,
    dateRange: {
      start: today(getLocalTimeZone()) as any,
      end: today(getLocalTimeZone()) as any,
    },
  });

  const queryConstraints = useMemo(() => {
    const constraints: QueryConstraint[] = [
      where("is_deleted", "==", false),
      where("branch", "==", branch),
    ];

    if (filters.status) {
      constraints.push(where("status", "==", filters.status));
    }
    if (filters.checkout_number) {
      constraints.push(where("checkout_number", "==", filters.checkout_number));
    }

    constraints.push(orderBy("created_at", "desc"));
    constraints.push(orderBy("checkout_number", "asc"));

    return constraints;
  }, [filters]);

  const { data, isLoading, refetch } = useCollectionQuery<RegisterBalance>(
    "register_balances",
    queryConstraints,
    [filters],
  );

  const allColumns = [
    { key: "checkout_number", label: "Caja" },
    /* { key: "type", label: "Tipo" }, */
    { key: "user_snapshot", label: "Cajero" },
    { key: "total_expenses", label: "Gastos" },
    { key: "sales", label: "Venta" },
    { key: "created_at", label: "Fecha y horario" },
    { key: "diff", label: "Diferencia" },

    { key: "actions", label: "Acciones" },
  ];
  const tableColumns = allColumns;

  const renderCell: BaseTableProps<RegisterBalance>["renderCell"] = (
    item,
    columnKey,
    handleDelete,
  ) => {
    const usd1 = item.money ? item.money.usd.cash1 * item.money.usd.rate1 : 0;
    const usd2 = item.money ? item.money.usd.cash2 * item.money.usd.rate2 : 0;
    const usd3 = item.money ? item.money.usd.cash3 * item.money.usd.rate3 : 0;

    switch (columnKey) {
      case "checkout_number": {
        // state as a small dot at the start of the row; the name shows on hover
        const title = REGISTER_BALANCE_STATUS_MAP[item.status].title;
        return (
          <span className="flex items-center gap-2 whitespace-nowrap" title={title}>
            <span
              role="img"
              aria-label={title}
              className={clsx(
                "size-2 rounded-full",
                item.status === "OPEN" ? "bg-default-400" : item.status === "PENDING" ? "bg-warning" : "bg-success",
              )}
            />
            {`#${item.checkout_number}`}
          </span>
        );
      }
      case "type":
        return item.is_fiscal ? "Fiscal" : "No Fiscal";
      case "sales":
        if (!item.money) return "--";

        return `$${moneyFormatter.format(item.money.cop.cash + (usd1 + usd2 + usd3) + item.total_expenses)}`;

      case "total_expenses":
        return <ShiftExpensesPopover shiftId={item.id} total={item.total_expenses} />;

      case "user_snapshot":
        return `${item.user_snapshot.name.split(" ")[0]} ${item.user_snapshot.last_name.split(" ")[0]}`;
      case "created_at":
        return (
          <div className="whitespace-nowrap leading-tight">
            <p>{shortDay(item.open_at ?? item.created_at)}</p>
            <p className="text-xs text-soft-light">
              {shiftHours(item)}
              {item.is_adjustment && (
                <span title="Periodo de ajuste: no cuenta en el neto ni en las diferencias" className="ml-1.5 rounded border border-soft-light/30 px-1 text-[10px]">
                  Ajuste
                </span>
              )}
            </p>
          </div>
        );
      case "status":
        return null;
        {
          /* <p
            className={clsx([
              "text-sm font-medium",
              { "text-warning": status === "PENDING" },
              { "text-success": status === "CHECKED" },
            ])}
          >
            {REGISTER_BALANCE_STATUS_MAP[status].title}
          </p> */
        }
      case "diff":
        if (item.status !== "CHECKED") return "--";
        if (!item.money) return "--";

        const { diff, isBalanced } = computeRegisterBalanceDiff(item);

        return (
          <div className="flex flex-col gap-0.5 items-center">
            <div
              className={clsx([
                "w-full h-fit rounded-full bg-soft-light/30 p-1 flex",
              ])}
            >
              <span
                className={clsx([
                  "w-full inline h-2 rounded-full",
                  isBalanced
                    ? "bg-success"
                    : diff < 0
                      ? "bg-error"
                      : "bg-warning",
                ])}
              />
            </div>
            <p
              className={clsx([
                "text-xs font-normal",
                isBalanced
                  ? "text-success"
                  : diff < 0
                    ? "text-error"
                    : "text-warning",
              ])}
            >
              {isBalanced
                ? "Perfecto"
                : diff < 0
                  ? `-$${numberFormatter.format(Math.abs(diff))}`
                  : `+$${numberFormatter.format(diff)}`}
            </p>
          </div>
        );
      case "actions":
        return (
          <div className="flex gap-2 justify-center sticky">
            <Button
              as={BranchLink}
              href={`/dashboard/cuadre-de-cajas/${item.id}/revision`}
              isIconOnly
              size="sm"
              variant="flat"
            >
              {item.status === "PENDING" ? <IconEyeCheck /> : <IconEdit />}
            </Button>
            {shiftHasCamera(item) ? (
              <Button
                isIconOnly
                size="sm"
                variant="flat"
                className="relative overflow-visible"
                aria-label={withVideo.has(item.id) ? "Video del cierre (guardado)" : "Video del cierre"}
                title={withVideo.has(item.id) ? "Video guardado" : "Sin video guardado"}
                onPress={() => setVideoFor(item.id)}
              >
                <IconVideo />
                {withVideo.has(item.id) ? <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-success ring-2 ring-background" /> : null}
              </Button>
            ) : null}
            <Button
              isIconOnly
              size="sm"
              color="danger"
              variant="flat"
              onPress={(e) => handleDelete(item, e)}
            >
              <IconTrash />
            </Button>
          </div>
        );
      default:
        return defaultCellValue(item, columnKey);
    }
  };

  const handleDelete = async (id: string, hardDelete: boolean = false) => {
    const res = await (hardDelete
      ? hardDeleteRegisterBalance(id)
      : softDeleteRegisterBalance(id));

    /* const res = await createUser(data); */

    if (!res.success) {
      toast.error(res.message);
      return;
    }

    refetch();
    toast.success("Cuadre de caja eliminado");
  };

  return (
    <main className="flex gap-5 h-full">
      {/*  <FloatingActionButton
        label="Nuevo"
        startContent={<IconPlus />}
        as={BranchLink}
        href="/dashboard/cuadre-de-cajas/crear"
      /> */}
      {/* CHART SECTION */}
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4">
        <CardTitle
          Icon={IconUserDollar}
          title="Cuadre de cajas"
          endContent={
            <Switch size="sm" isSelected={showAdjustments} onValueChange={setShowAdjustments}>
              <span className="text-xs">Mostrar ajustes</span>
            </Switch>
          }
        />
        <div className="w-full overflow-y-auto h-full flex justify-center">
          <DynamicTable<RegisterBalance>
            columns={tableColumns}
            data={showAdjustments ? data : data.filter((b) => !b.is_adjustment)}
            topContent={
              <RegisterBalanceToolbar
                setFilters={setFilters}
                filters={filters}
              />
            }
            isLoading={isLoading}
            renderCell={renderCell}
            onDeleteAction={handleDelete}
          />
        </div>
      </section>
      {expenseVideo ? <ShiftVideoModal expenseId={expenseVideo} isOpen onOpenChange={(open) => !open && setExpenseVideo(null)} /> : null}
      {videoFor ? <ShiftVideoModal balanceId={videoFor} isOpen onOpenChange={(open) => {
          if (!open) {
            setVideoFor(null);
            loadWithVideo();
          }
        }} /> : null}
    </main>
  );
}
