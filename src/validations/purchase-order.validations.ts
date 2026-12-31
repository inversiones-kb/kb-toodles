import { BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { z } from "zod";

// An order's status follows its most behind store (see utils/order-stage.ts): SENT on its way, ARRIVED in the warehouse,
// COUNTED the employee finished counting, RECTIFIED the admin checked it against the invoice, LOADED entered into ADN.
export const ORDER_STATUSES = ["DRAFT", "SENT", "ARRIVED", "COUNTED", "RECTIFIED", "LOADED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_MAP: Record<OrderStatus, { title: string; color: "default" | "warning" | "primary" | "secondary" | "success" }> = {
  DRAFT: { title: "Borrador", color: "warning" },
  SENT: { title: "Enviado", color: "primary" },
  ARRIVED: { title: "En el depósito", color: "secondary" },
  COUNTED: { title: "Contado", color: "secondary" },
  RECTIFIED: { title: "Rectificado", color: "success" },
  LOADED: { title: "Cargado en ADN", color: "default" },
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
  /** The code is reserved for a product ADN does not have yet. */
  is_new: perBranch(z.boolean()).optional(),
  /** Set when the user unlinked a branch, so it isn't auto-paired again. */
  pair_off: z.boolean().optional(),
  qty: perBranch(z.number().positive().max(1_000_000)),
  /** The store found it and it was not on the list: waiting for her to say which product it is. */
  found: perBranch(z.boolean()).optional(),
  /** Units (order unit) the store had counted apart under another name, added to this line. */
  merged: perBranch(z.number().nonnegative()).optional(),
  /** What the store had called it, when she said which product it was: the store is told, with its code. */
  was: perBranch(z.string().max(200)).optional(),
  /** Neither ordered nor on an invoice (found, or added by hand): its quantity is only what there is. */
  unbilled: perBranch(z.boolean()).optional(),
  /** The invoice row the line came from: giving it a product teaches the supplier's memory. */
  source: perBranch(z.object({ invoice: z.string().max(60), id: z.string().max(80), row: z.number().int().positive().optional(), ref: z.string().max(40).optional() })).optional(),
  /** The paper's unit price (pesos) when it does not give the row's total: she has to say the real cost. */
  cost_doubt: perBranch(z.number().nonnegative()).optional(),
  /** Invoice rows without a product yet: what it can be, and whether memory knows that text as several. */
  options: perBranch(z.array(z.object({ code: z.string().max(20), name: z.string().max(200) })).max(40)).optional(),
  /** The invoice row in the inventory's words: what the product search starts with. */
  search: perBranch(z.string().max(80)).optional(),
  ambiguous: perBranch(z.boolean()).optional(),
  /** Its product was offered by the search and nobody has said yes. */
  suggested: perBranch(z.boolean()).optional(),
  /** What she ordered, kept when the supplier's invoice changed `qty` (which is then what the invoice says should arrive). */
  ordered: perBranch(z.number().nonnegative().max(1_000_000)).optional(),
  /** One invoice row shared among several codes (utils/split-line.ts). `mix`: the invoice only says the total. */
  split: z.object({ id: z.string().max(60), total: z.number().positive().max(1_000_000), mix: z.boolean(), /** What the invoice row said. */ text: z.string().max(200).optional() }).optional(),
  unit: z.string().max(20),
  /** Pieces in one order unit (a "doc" is 12 without saying so). */
  pieces_per_unit: z.number().positive().max(1_000_000).nullable().optional(),
  /** Supplier cost of one whole order unit (bundle), in COP. */
  cost: z.number().nonnegative().max(1e12).nullable().optional(),
  /** Sale price of one piece, in COP. */
  price: z.number().nonnegative().max(1e12).nullable().optional(),
  // The invoice import writes long notes (what the invoice said, doubts); 200 made every save of such an order fail.
  note: z.string().max(1000),
  /** Checking (SENT onward): what really arrived per branch, in the order unit. Missing = as ordered. */
  received: perBranch(z.number().nonnegative().max(1_000_000)).optional(),
  /** What the store's warehouse employee counted per branch (order unit; never shown the ordered amount). `received` stays the admin's final figure. */
  counted: perBranch(z.number().nonnegative().max(1_000_000)).optional(),
  /** The admin asks the employee to count this line again. */
  recount: perBranch(z.boolean()).optional(),
  /** Employee's photo of the product (Storage path), per branch: stands in for the physical sample. */
  photo: perBranch(z.string().max(200)).optional(),
  /** The admin wants another photo: holds the `photo_at` she saw, so the next upload answers it. */
  rephoto: perBranch(z.string().max(40)).optional(),
  /** When the store last sent the photo. */
  photo_at: perBranch(z.string().max(40)).optional(),
  /** The admin wants to see this product in her hands: the store keeps it apart. */
  set_aside: perBranch(z.coerce.number().int().min(0).max(999)).optional(),
  /** When the admin sent the request to the store: until then the store sees nothing. */
  asked: perBranch(z.string().max(40)).optional(),
  /** Someone verified this line against the invoice. */
  verified: perBranch(z.boolean()).optional(),
  /** Legacy: every branch of the line verified. */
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
  /** Per store, set by the admin: who checked the store's part against the invoice, and who loaded it into ADN. */
  reviewed: perBranch(z.object({ at: z.string().max(40), by: z.string().max(60) })).optional(),
  adn_done: perBranch(z.object({ at: z.string().max(40), by: z.string().max(60) })).optional(),
  /** Per store: she took back "Cargado en ADN", so the app no longer marks it by itself. */
  adn_undone: perBranch(z.boolean()).optional(),
  /** Per store: when the warehouse said the goods arrived (the employee's tap, or the admin by hand). */
  arrival: perBranch(z.object({ at: z.string().max(40), by: z.string().max(60), employee_id: z.string().max(60).optional() })).optional(),
  /** Pesos per dollar used on this order, when the admin typed a cost or price in dollars. */
  usd_rate: z.number().positive().max(1_000_000).optional(),
  /** Stores whose products came from the supplier's invoice, with nothing ordered before. */
  from_invoice: perBranch(z.boolean()).optional(),
  lines: z.array(orderLineSchema).max(600),
  /** Found lines she merged or removed: a save without them must not bring them back. */
  resolved: z.array(z.string().max(60)).max(600).optional(),
});
export type OrderBody = z.infer<typeof orderBodySchema>;

export interface PurchaseOrder extends OrderBody {
  /** Labels sent to a store's printer, per product code. Written only by the print route: saving an order never touches it. */
  labels_printed?: Partial<Record<(typeof BUSINESS_BRANCHES)[number], Record<string, number>>>;
  /** The store's employee said the printed labels are on the goods. Written only by the reception route. */
  labels_stuck?: Partial<Record<(typeof BUSINESS_BRANCHES)[number], { at: string; by: string; employee_id: string }>>;
  id: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  received_at: string | null;
  rectified_at?: string | null;
  /** Loaded into ADN's stock ahead of the goods (a reception note per branch) while the order is still SENT: that stock is "on the way", not on the shelf. */
  adn_loaded?: Partial<Record<(typeof BUSINESS_BRANCHES)[number], { note: string; at: string }>>;
  /** The store's warehouse count of this order (lines' `received`): who counted, when, and whether they finished. */
  /** `redo`: the only lines open while a recount the admin asked for is being done. */
  reception?: Partial<Record<(typeof BUSINESS_BRANCHES)[number], { by: string; employee_id?: string; at: string; done: boolean; redo?: string[] }>>;
  /** Each store's stage, kept in step by the server (see utils/order-stage.ts). */
  stages?: Partial<Record<(typeof BUSINESS_BRANCHES)[number], "SENT" | "ARRIVED" | "COUNTED" | "REVIEWED" | "LOADED">>;
}

export interface PurchaseOrderSummary {
  /** Stores whose products still have no printed labels: the order stays in «Por hacer». */
  unlabeled?: (typeof BUSINESS_BRANCHES)[number][];
  /** Stores whose labels are printed but not yet on the goods. */
  unstuck?: (typeof BUSINESS_BRANCHES)[number][];
  done_at?: string;
  id: string;
  ref: string;
  /** What it is about, shown when she wrote no reference. */
  auto_ref?: string;
  supplier: string;
  status: OrderStatus;
  branches: (typeof BUSINESS_BRANCHES)[number][];
  line_count: number;
  /** Lines whose arrived quantity differs from the ordered one (received/rectified orders). */
  diff_count?: number;
  /** Branches whose ADN stock already holds this order (see PurchaseOrder.adn_loaded). */
  adn_loaded?: PurchaseOrder["adn_loaded"];
  reception?: PurchaseOrder["reception"];
  stages?: PurchaseOrder["stages"];
  /** "branch:code" of every product with a quantity, to spot repeats across drafts. */
  product_keys: string[];
  created_at: string;
  updated_at: string;
}
