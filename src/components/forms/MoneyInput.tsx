import { Input, InputProps } from "@heroui/react";
import { NumericFormat } from "react-number-format";

// For fields outside a react-hook-form (FormattedNumberInput is the form one): shows 1.250.000 while typing, and hands back the plain
// digits ("1250000") so callers keep their string state and Number(value).
type Props = Omit<InputProps, "value" | "onValueChange" | "type" | "onChange"> & {
  value: string;
  onValueChange: (plain: string) => void;
  decimalScale?: number;
};

export function MoneyInput({ value, onValueChange, decimalScale = 0, ...rest }: Props) {
  return (
    <NumericFormat
      customInput={Input}
      thousandSeparator="."
      decimalSeparator=","
      decimalScale={decimalScale}
      allowNegative={false}
      inputMode={decimalScale ? "decimal" : "numeric"}
      value={value}
      onValueChange={(v) => onValueChange(v.value)}
      {...rest}
    />
  );
}
