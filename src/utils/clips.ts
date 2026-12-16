import type { BusinessBranch } from "@/types/businessBranch.types";

// Camera channel on each store's DVR that sees each register (a register with no entry has no camera).
// Colón: fill in when its DVR is set up.
export const CAMERA_CHANNEL: Record<BusinessBranch, Record<number, number>> = {
  "la-fria": { 1: 4, 2: 4, 3: 5, 4: 5 },
  colon: {},
};

// The count takes about 25 minutes, and ends when the cashier closes the shift.
export const CLIP_LEAD_MS = 25 * 60 * 1000;
export const CLIP_TAIL_MS = 5 * 60 * 1000;

export type ClipShift = { id: string; checkout_number: number; closed_at: Date };
export type ClipWindow = { channel: number; start: Date; end: Date; balance_ids: string[] };

/** One window per camera: each mismatched shift's last 25 minutes, with overlapping ones (two registers on the same camera) merged. */
export function clipWindows(shifts: ClipShift[], channels: Record<number, number>): ClipWindow[] {
  const out: ClipWindow[] = [];
  for (const channel of new Set(Object.values(channels))) {
    const mine = shifts
      .filter((s) => channels[s.checkout_number] === channel)
      .sort((a, b) => a.closed_at.getTime() - b.closed_at.getTime());
    for (const s of mine) {
      const start = new Date(s.closed_at.getTime() - CLIP_LEAD_MS);
      const end = new Date(s.closed_at.getTime() + CLIP_TAIL_MS);
      const last = out.filter((w) => w.channel === channel).at(-1);
      if (last && start <= last.end) {
        last.end = end > last.end ? end : last.end;
        last.balance_ids.push(s.id);
      } else out.push({ channel, start, end, balance_ids: [s.id] });
    }
  }
  return out;
}

/** Stable id so a window is never cut twice. */
export const clipId = (branch: string, w: Pick<ClipWindow, "channel" | "start">) => `${branch}_${w.channel}_${w.start.getTime()}`;

/** "2026-12-16 15:00" (Caracas clock, no offset) or any ISO date with its own offset. NaN date when it is not a date. */
export const parseWhen = (s: string) => new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.trim().replace(" ", "T")}-04:00`);
export const MAX_MANUAL_CLIP_MS = 30 * 60 * 1000;
