import { useSyncExternalStore } from "react";

// Phone list and desktop table are different markup: mount only the one in use (halves the rows).
const WIDE = "(min-width: 640px)";
export default function useIsWide() {
  return useSyncExternalStore(
    (cb) => (window.matchMedia(WIDE).addEventListener("change", cb), () => window.matchMedia(WIDE).removeEventListener("change", cb)),
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}
