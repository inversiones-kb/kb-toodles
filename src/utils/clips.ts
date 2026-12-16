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
