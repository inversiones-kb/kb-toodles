"use client";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from "@heroui/react";
import { IconVideo } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { CAMERA_CHANNEL } from "@/utils/clips";
import ShiftVideoModal from "./ShiftVideoModal";
import { where } from "firebase/firestore";
import { useCollectionQuery } from "@/hooks/useCollectionQuery";
import { timeAmPm } from "@/utils/clock";
import { moneyFormatter } from "@/utils/formatters";
import { transformExpense } from "@/utils/normalizers/normalizeExpenses";
import type { Expense } from "@/validations/expense.validations";

// The shift's expenses total in the table; pressing it lists them (looked up only when it opens, so a table of
// many shifts does not run one query per row).
export default function ShiftExpensesPopover({
  shiftId,
  total,
}: {
  shiftId: string;
  total: number;
}) {
  const label = "$" + moneyFormatter.format(total);
  // the expense's video opens here, outside the popover, so it stays when the popover closes
  const [videoFor, setVideoFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!total) return <span>{label}</span>;
  return (
    <>
      <Popover
        placement="bottom"
        showArrow
        isOpen={open}
        onOpenChange={setOpen}
      >
        <PopoverTrigger>
          <Button
            size="sm"
            variant="light"
            className="min-w-0 h-7 px-2 -mx-2 underline decoration-dotted underline-offset-4"
          >
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <Expenses
            shiftId={shiftId}
            total={label}
            onVideo={(id) => {
              setOpen(false); // the list gives way to the video
              setVideoFor(id);
            }}
          />
        </PopoverContent>
      </Popover>
      {videoFor ? (
        <ShiftVideoModal
          expenseId={videoFor}
          isOpen
          onOpenChange={(open) => !open && setVideoFor(null)}
        />
      ) : null}
    </>
  );
}

function Expenses({
  shiftId,
  total,
  onVideo,
}: {
  shiftId: string;
  total: string;
  onVideo: (expenseId: string) => void;
}) {
  const { data, isLoading } = useCollectionQuery<Expense>(
    "expenses",
    [where("shift_id", "==", shiftId), where("is_deleted", "==", false)],
    [shiftId],
    transformExpense,
  );
  // which expenses already have a video (green) or have one being cut
  const [marks, setMarks] = useState<Record<string, "done" | "pending">>({});
  const loadMarks = useCallback(async () => {
    try {
      const j = await (
        await authFetch(`/api/clips/expense?shift=${shiftId}`)
      ).json();
      if (j.success) setMarks(j.marks);
    } catch {
      /* a hint only */
    }
  }, [shiftId]);
  useEffect(() => {
    void loadMarks();
  }, [loadMarks]);
  const rows = [...data].sort((a, b) => +a.created_at - +b.created_at);

  return (
    <div className="w-80 p-2 flex flex-col gap-2">
      <p className="text-sm font-semibold">Gastos del turno</p>
      {isLoading ? (
        <div className="flex justify-center py-3">
          <Spinner size="sm" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-soft-light">
          No hay gastos registrados en el detalle.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((e) => (
            <li key={e.id} className="flex items-baseline gap-2 text-sm">
              <span className="text-xs text-soft-light tabular-nums whitespace-nowrap">
                {timeAmPm(e.created_at)}
              </span>
              <span className="flex-1 min-w-0 truncate">
                {e.description?.trim() || "Sin concepto"}
              </span>
              <span className="tabular-nums whitespace-nowrap">
                {e.currency === "COP" ? "$" : e.currency + " "}
                {moneyFormatter.format(e.amount)}
              </span>
              {CAMERA_CHANNEL[e.branch]?.[e.checkout_number] ? (
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  className="relative -my-1 h-7 w-7 min-w-0 overflow-visible"
                  aria-label="Video del gasto"
                  title={
                    marks[e.id] === "done"
                      ? "Video guardado"
                      : marks[e.id] === "pending"
                        ? "Cortando el video…"
                        : "Ver video del gasto"
                  }
                  onPress={() => onVideo(e.id)}
                >
                  <IconVideo size={16} />
                  {marks[e.id] ? (
                    <span
                      className={
                        "absolute right-0 top-0 size-2 rounded-full " +
                        (marks[e.id] === "done" ? "bg-success" : "bg-warning")
                      }
                    />
                  ) : null}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{total}</span>
      </div>
    </div>
  );
}
