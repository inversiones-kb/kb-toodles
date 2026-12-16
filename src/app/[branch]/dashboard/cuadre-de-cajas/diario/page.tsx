"use client";

import CardTitle from "@/components/home/CardTitle";
import {
  Icon24Hours,
  IconChevronLeft,
  IconChevronRight,
  IconUserDollar,
} from "@tabler/icons-react";
import { getLocalTimeZone, parseDate, today } from "@internationalized/date";
import { Suspense, useMemo, useState } from "react";
import { RegisterBalance } from "@/validations/registerBalance.validations";
import { Button, DateRangePicker, Spinner } from "@heroui/react";

import { RegisterBalanceFilters } from "@/components/registerBalances/RegisterBalanceTableToolbar";
import {
  and,
  or,
  orderBy,
  QueryCompositeFilterConstraint,
  QueryConstraint,
  where,
} from "firebase/firestore";

import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { useParams, useSearchParams } from "next/navigation";
import { BUSINESS_BRANCH_MAP } from "@/types/businessBranch.types";
import { dateToString } from "@/utils/dateUtils";
import EmptyState from "@/components/general/EmptyState";
import RegisterBalanceCard from "@/components/registerBalances/RegisterBalanceCard";

/** The day in `?date=YYYY-MM-DD`, else today. */
function dayFrom(value: string | null) {
  try {
    if (value) return parseDate(value);
  } catch {
    // A mistyped date falls back to today.
  }
  return today(getLocalTimeZone());
}

export default function Page() {
  return (
    <Suspense>
      <DaylyRegisterBalancesPage />
    </Suspense>
  );
}

function DaylyRegisterBalancesPage() {
  const branch = useParams().branch as keyof typeof BUSINESS_BRANCH_MAP;

  const day = dayFrom(useSearchParams().get("date"));

  const [filters, setFilters] = useState<RegisterBalanceFilters>({
    search: "",
    status: "PENDING",
    checkout_number: undefined,
    dateRange: {
      start: day as any,
      end: day as any,
    },
  });

  const queryConstraints = useMemo(() => {
    const ors = [
      where("is_deleted", "==", false),
      where("branch", "==", branch),
    ];
    const ands = [];
    const constraints: (QueryConstraint | QueryCompositeFilterConstraint)[] =
      [];

    /*  if (filters.status) {
      ors.push(where("status", "==", filters.status));
    } */

    if (filters.dateRange) {
      const start = new Date(
        filters.dateRange.start.toDate(getLocalTimeZone()),
      );
      start.setHours(0, 0, 0, 0);

      const end = new Date(filters.dateRange.end.toDate(getLocalTimeZone()));

      end.setHours(23, 59, 59, 999);

      ands.push(
        and(where("created_at", ">=", start), where("created_at", "<=", end)),
      );
    }

    constraints.push(and(...ands, ...ors));

    constraints.push(orderBy("checkout_number", "asc"));

    return constraints;
  }, [filters]);

  const { data, isLoading, refetch } = useCollectionQuery<RegisterBalance>(
    "register_balances",
    queryConstraints,
    [filters],
  );

  function changeDatePeriod(orientation: -1 | 1) {
    // The day stays in the address, so coming back from a review lands on it again.
    const next = filters.dateRange!.start.add({ days: orientation });
    window.history.replaceState(null, "", `?date=${next.toString()}`);
    setFilters((e) => ({
      ...e,
      dateRange: {
        start: e.dateRange!.start.add({ days: 1 * orientation }),
        end: e.dateRange!.end.add({ days: 1 * orientation }),
      },
    }));
  }

  return (
    <main className="flex gap-5 h-full">
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4">
        <CardTitle
          Icon={Icon24Hours}
          title="Cuadre de cajas diario"
          endContent={
            <div className="flex items-center gap-3">
              <Button onPress={() => changeDatePeriod(-1)}>
                <IconChevronLeft />{" "}
              </Button>
              <p className="w-full max-w-3xs text-center">
                {dateToString(
                  filters.dateRange?.start.toDate(getLocalTimeZone()),
                )}
              </p>

              <Button
                isDisabled={
                  filters.dateRange!.end.compare(today(getLocalTimeZone())) >= 0
                }
                onPress={() => changeDatePeriod(1)}
              >
                <IconChevronRight />
              </Button>
            </div>
          }
        />

        <div className="w-full overflow-y-auto h-full flex flex-col gap-5">
          {isLoading ? (
            <div className="flex justify-center w-full h-fit">
              <Spinner label="Cargando cuadres de caja..." />
            </div>
          ) : null}

          {!isLoading && data ? (
            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              {data.map((item) => {
                return (
                  <RegisterBalanceCard
                    key={item.id}
                    data={item}
                    dayShifts={data}
                    refetch={refetch}
                  />
                );
              })}
            </div>
          ) : null}

          {!isLoading && !data.length ? (
            <div className="">
              <EmptyState title="No hay cuadres de caja este día" />
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
