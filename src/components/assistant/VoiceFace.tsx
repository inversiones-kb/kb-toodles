import clsx from "clsx";
import type { Ref } from "react";

/** Warm, like the logo's phoenix, around the app's own pink. */
const RIM = "bg-[conic-gradient(from_0deg,#ffb347,#ff5f45,hsl(var(--heroui-primary)),#8b5cf6,#38bdf8,hsl(var(--heroui-primary)),#ffb347)]";

/**
 * Who she talks to: a glass bubble with a turning rim of colour and two eyes that tell what it is doing (closed while
 * connecting or paused, looking around while it thinks, moving with the voice). `--level` (0 to 1) is written on `ref`
 * every frame; even at its loudest it stays inside its box.
 */
export default function VoiceFace({ ref, state, small }: { ref: Ref<HTMLDivElement>; state: "connecting" | "listening" | "thinking" | "speaking" | "asleep" | "failed"; small: boolean }) {
  const asleep = state === "asleep" || state === "connecting" || state === "failed";
  const thinking = state === "thinking";
  const spin = thinking ? "[animation-duration:1.8s]" : "[animation-duration:7s]";
  // The rim turns while its outline changes; out of round and turning is what makes it wobble.
  const rim = thinking ? "[animation:spin_1.8s_linear_infinite,voice-wobble_1.6s_ease-in-out_infinite]" : "[animation:spin_7s_linear_infinite,voice-wobble_4.5s_ease-in-out_infinite]";
  return (
    <div ref={ref} aria-hidden className={clsx("relative my-2 transition-[opacity,filter,width,height] duration-500", small ? "h-24 w-24" : "h-44 w-44", (state === "asleep" || state === "failed") && "grayscale", state === "failed" && "opacity-40", state === "asleep" && "opacity-70")}>
      {/* Asleep (waking up, or paused): little z's rise from behind. Not on an error: that is not resting. */}
      {asleep && state !== "failed" &&
        ["left-[70%] text-sm", "left-[78%] text-lg [animation-delay:0.8s]", "left-[86%] text-2xl [animation-delay:1.6s]"].map((z) => (
          <span key={z} className={clsx("absolute top-[18%] font-semibold text-light opacity-0 [animation:voice-sleep_2.4s_ease-out_infinite] motion-reduce:opacity-60 motion-reduce:[animation:none]", z)}>
            z
          </span>
        ))}
      <div className={clsx("absolute inset-[14%] animate-spin rounded-full blur-2xl [opacity:calc(0.35+var(--level,0)*0.6)] [scale:calc(1+var(--level,0)*0.35)] motion-reduce:animate-none", RIM, spin)} />
      <div className={clsx("absolute inset-[10%] [scale:calc(1+var(--level,0)*0.16)] motion-reduce:[animation:none]", thinking ? "[animation:voice-float_1.6s_ease-in-out_infinite]" : "[animation:voice-float_4s_ease-in-out_infinite]")}>
        <div className={clsx("absolute inset-0 rounded-full blur-[3px] motion-reduce:[animation:none]", RIM, rim)} />
        <div className="absolute inset-[11%] rounded-full bg-[radial-gradient(circle_at_50%_70%,#4a1f38,#17111a_75%)] blur-[5px] [animation:voice-wobble_3.2s_ease-in-out_infinite_reverse] motion-reduce:[animation:none]" />
        {/* The shine on the glass. */}
        <div className="absolute left-[18%] top-[12%] h-[14%] w-[26%] -rotate-[30deg] rounded-full bg-white/30 blur-[4px]" />
        <div className={clsx("absolute inset-0 flex items-center justify-center gap-[13%]", thinking && "[animation:voice-look_2.4s_ease-in-out_infinite] motion-reduce:[animation:none]")}>
          {["", "[animation-delay:0.04s]"].map((delay, i) => (
            <span
              key={i}
              className={clsx(
                "rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)] transition-[height,width] duration-200",
                asleep ? "h-[3%] w-[11%]" : clsx("w-[8%] [animation:voice-blink_4s_infinite] motion-reduce:[animation:none]", state === "speaking" ? "[height:calc(15%+var(--level,0)*13%)]" : "h-[20%]", delay),
              )}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
