import type { PayShift } from "@/utils/payroll";

// One color per shift, the same on every payroll screen: `tint` washes a block, `pill` is the shift's label, `bar` the strip at a row's edge.
export const SHIFT_TONE: Record<PayShift, { tint: string; pill: string; bar: string }> = {
  MORNING: { tint: "[background-image:linear-gradient(rgb(56_189_248/0.12),rgb(56_189_248/0.12))]", pill: "bg-sky-400/20 text-sky-300", bar: "border-l-sky-400/70" },
  AFTERNOON: { tint: "[background-image:linear-gradient(rgb(167_139_250/0.12),rgb(167_139_250/0.12))]", pill: "bg-violet-400/20 text-violet-300", bar: "border-l-violet-400/70" },
  FULL: { tint: "[background-image:linear-gradient(rgb(148_163_184/0.12),rgb(148_163_184/0.12))]", pill: "bg-slate-400/20 text-slate-300", bar: "border-l-slate-400/70" },
};
