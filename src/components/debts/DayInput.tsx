"use client";

import { Button, DatePicker } from "@heroui/react";
import { CalendarDate, parseDate } from "@internationalized/date";
import { INPUT } from "./fields";

/** A day as "2026-12-15" (or ""), with HeroUI's picker: the app's provider gives it es-VE (day/month/year). */
export default function DayInput({ label, value, onChange, max, clearable, isDisabled }: { label: string; value: string; onChange: (day: string) => void; max?: string; clearable?: boolean; isDisabled?: boolean }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <DatePicker
        label={label}
        showMonthAndYearPickers
        // "septiembre de 2026" does not fit in the default 256.
        calendarWidth={300}
        isDisabled={isDisabled}
        value={value ? parseDate(value) : null}
        maxValue={max ? parseDate(max) : undefined}
        onChange={(day: CalendarDate | null) => onChange(day ? day.toString() : "")}
        classNames={{ inputWrapper: INPUT.inputWrapper }}
      />
      {clearable && value && !isDisabled && (
        <Button size="sm" variant="light" onPress={() => onChange("")}>
          Quitar fecha
        </Button>
      )}
    </div>
  );
}
