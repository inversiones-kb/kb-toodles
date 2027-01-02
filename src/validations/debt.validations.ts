import { z } from "zod";
import { CURRENCIES } from "@/utils/debts";

const amount = z.number().positive().max(1e12);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency = z.enum(CURRENCIES);
/** A scanned paper of this module, or the photo or PDF of an order's invoice. */
const photo = z.string().regex(/^(debts|invoices)\/[\w-]+\.(jpg|pdf)$/).optional();

export const debtSchema = z.object({
  creditor: z.string().trim().min(2).max(100),
  concept: z.string().trim().max(200),
  amount,
  currency,
  date: day,
  due: day.or(z.literal("")),
  /** New debts only: the chat card's id, so tapping it twice writes one debt. */
  key: z.string().uuid().optional(),
  /** New debts only: bought cash, it is born paid. */
  cash: z.boolean().optional(),
  photo,
  order_id: z.string().max(60).nullable(),
  branch: z.string().max(20).nullable(),
});
export type DebtBody = z.infer<typeof debtSchema>;

export const creditorPaymentSchema = z.object({
  creditor: z.string().trim().min(2).max(100),
  currency,
  amount,
  paid: z.object({ amount, currency }).nullable(),
  date: day,
  note: z.string().trim().max(200),
  photo,
});

export const debtActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("unpay"), payment_id: z.string().max(60) }),
  z.object({ action: z.literal("edit"), debt: debtSchema }),
  z.object({ action: z.literal("delete") }),
]);
