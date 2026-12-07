import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { z } from "zod";

// SENT: on its way. RECEIVED: arrived and put in the warehouse, not checked yet. RECTIFIED: someone checked
// it against the invoice (complete, or the differences noted): the order is closed.
export const ORDER_STATUSES = ["DRAFT", "SENT", "RECEIVED", "RECTIFIED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_MAP: Record<OrderStatus, { title: string; color: "warning" | "primary" | "secondary" | "success" }> = {
  DRAFT: { title: "Borrador", color: "warning" },
  SENT: { title: "Enviado", color: "primary" },
  RECEIVED: { title: "Recibido", color: "secondary" },
  RECTIFIED: { title: "Rectificado", color: "success" },
};

// Link to the ADN product of one branch (codes differ between branches).
const linkSchema = z.object({ code: z.string().max(20), name: z.string().max(200) });
const perBranch = <T extends z.ZodTypeAny>(schema: T) =>
  z.object(Object.fromEntries(BUSINESS_BRANCHES.map((b) => [b, schema.optional()])) as Record<(typeof BUSINESS_BRANCHES)[number], z.ZodOptional<T>>);

export const orderLineSchema = z.object({
  id: z.string().min(1).max(60),
  /** ADN name when linked, free text otherwise. */
  description: z.string().max(200),
  /** Block title in the sheet; defaults to the product's category. */
  group: z.string().max(60),
  links: perBranch(linkSchema),
  /** Set when the user unlinked a branch, so it isn't auto-paired again. */
  pair_off: z.boolean().optional(),
  qty: perBranch(z.number().positive().max(1_000_000)),
  unit: z.string().max(20),
  /** Pieces in one order unit (a "doc" is 12 without saying so). */
  pieces_per_unit: z.number().positive().max(1_000_000).nullable().optional(),
  /** Supplier cost of one whole order unit (bundle), in COP. */
  cost: z.number().nonnegative().max(1e12).nullable().optional(),
  /** Sale price of one piece, in COP. */
  price: z.number().nonnegative().max(1e12).nullable().optional(),
  note: z.string().max(200),
  /** Checking (SENT onward): what really arrived per branch, in the order unit. Missing = as ordered. */
  received: perBranch(z.number().nonnegative().max(1_000_000)).optional(),
  /** Someone verified this line against the invoice. */
  checked: z.boolean().optional(),
  receipt_note: z.string().max(200).optional(),
});
export type OrderLine = z.infer<typeof orderLineSchema>;

// What the editor sends; the server adds ids, dates, branches and line_count.
export const orderBodySchema = z.object({
  ref: z.string().max(60),
  supplier: z.string().max(100),
  status: z.enum(ORDER_STATUSES),
  /** Free text: the account may be shared, so who did it is typed. */
  received_by: z.string().max(60).optional(),
  rectified_by: z.string().max(60).optional(),
  lines: z.array(orderLineSchema).max(600),
});
export type OrderBody = z.infer<typeof orderBodySchema>;

export interface PurchaseOrder extends OrderBody {
  id: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  received_at: string | null;
  rectified_at?: string | null;
}

export interface PurchaseOrderSummary {
  id: string;
  ref: string;
  supplier: string;
  status: OrderStatus;
  branches: (typeof BUSINESS_BRANCHES)[number][];
  line_count: number;
  /** Lines whose arrived quantity differs from the ordered one (received/rectified orders). */
  diff_count?: number;
  /** "branch:code" of every product with a quantity, to spot repeats across drafts. */
  product_keys: string[];
  created_at: string;
  updated_at: string;
}
