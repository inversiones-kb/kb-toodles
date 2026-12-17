import type { BusinessBranch } from "@/types/businessBranch.types";

// Camera channel on each store's DVR that sees each register (a register with no entry has no camera).
// Colón: fill in when its DVR is set up.
// How much wider than recorded a channel's video is shown (the camera stores it squeezed: channel 5, 1440x1620, looks
// right at 1.7). Display only: the clip itself is untouched. Channels not listed show as recorded.
export const CHANNEL_STRETCH: Record<number, number> = { 5: 1.7 };

export const CAMERA_CHANNEL: Record<BusinessBranch, Record<number, number>> = {
  "la-fria": { 1: 4, 2: 4, 3: 5, 4: 5 },
  colon: {},
};

// The count takes about 25 minutes, and ends when the cashier closes the shift.
export const CLIP_LEAD_MS = 25 * 60 * 1000;
export const CLIP_TAIL_MS = 5 * 60 * 1000;

export type ClipShift = { id: string; checkout_number: number; closed_at: Date };
export type ClipWindow = { channel: number; start: Date; end: Date; balance_ids: string[] };

/** One window per shift that has a camera: its last 25 minutes plus the tail. Registers that share a camera each get their own clip. */
export function clipWindows(shifts: ClipShift[], channels: Record<number, number>): ClipWindow[] {
  return shifts
    .filter((s) => channels[s.checkout_number])
    .sort((a, b) => a.closed_at.getTime() - b.closed_at.getTime())
    .map((s) => ({
      channel: channels[s.checkout_number],
      start: new Date(s.closed_at.getTime() - CLIP_LEAD_MS),
      end: new Date(s.closed_at.getTime() + CLIP_TAIL_MS),
      balance_ids: [s.id],
    }));
}

/** Stable id so a window is never cut twice. */
export const clipId = (branch: string, w: Pick<ClipWindow, "channel" | "start">) => `${branch}_${w.channel}_${w.start.getTime()}`;

/** "2026-12-16 15:00" (Caracas clock, no offset) or any ISO date with its own offset. NaN date when it is not a date. */
export const parseWhen = (s: string) => new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.trim().replace(" ", "T")}-04:00`);
export const MAX_MANUAL_CLIP_MS = 30 * 60 * 1000;

/** A closed shift of a register that has a camera: the only ones whose video can be asked for (matched or not). */
export const shiftHasCamera = (b: { branch: string; checkout_number: number; status: string; closed_at?: unknown }) =>
  b.status !== "OPEN" && !!b.closed_at && !!(CAMERA_CHANNEL as Record<string, Record<number, number>>)[b.branch]?.[b.checkout_number];

// Video of an expense (money leaving the drawer), on the camera of its register: 10 minutes before the moment it was
// registered (people register AFTER handing the money, so the real event is earlier; owner decision 2026-12-16) and 3 after.
// When the cashier says the money left N minutes ago (big expenses ask), the window starts N minutes earlier still.
// Those from this amount up (pesos) are cut on their own; any expense can be asked for.
export const EXPENSE_CLIP_LEAD_MS = 10 * 60 * 1000;
export const EXPENSE_CLIP_TAIL_MS = 3 * 60 * 1000;
export const EXPENSE_AUTO_MIN_COP = 100_000;

export type ClipExpense = { id: string; shift_id: string; checkout_number: number; created_at: Date; amount: number; currency: string; money_out_min_ago?: number };
/** Choices of "how long ago did the money leave?" on the cashier's form (0 = just now). */
export const MONEY_OUT_CHOICES = [0, 5, 10, 15] as const;

/** The window of an expense on its register's camera, or null when that register has none. */
export function expenseWindow(e: Pick<ClipExpense, "checkout_number" | "created_at" | "money_out_min_ago">, channels: Record<number, number>) {
  const channel = channels[e.checkout_number];
  if (!channel) return null;
  return { channel, start: new Date(e.created_at.getTime() - Math.min(Math.max(e.money_out_min_ago ?? 0, 0), 30) * 60 * 1000 - EXPENSE_CLIP_LEAD_MS), end: new Date(e.created_at.getTime() + EXPENSE_CLIP_TAIL_MS) };
}

/** Big enough to be cut without anyone asking (pesos only: the other currencies are small and have no common amount). */
export const wantsAutoClip = (e: Pick<ClipExpense, "amount" | "currency">) => e.currency === "COP" && e.amount >= EXPENSE_AUTO_MIN_COP;
