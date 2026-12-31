/** A bottom sheet on a phone, a centered modal on a computer: HeroUI's Modal with these props. */
export const SHEET = {
  placement: "bottom-center",
  backdrop: "blur",
  // The default spring of the modal feels slow on a phone.
  motionProps: {
    variants: {
      enter: { y: 0, opacity: 1, transition: { duration: 0.18, ease: "easeOut" } },
      exit: { y: 80, opacity: 0, transition: { duration: 0.12, ease: "easeIn" } },
    },
  },
  // On a computer the default margin is 4rem a side: with a 90dvh sheet the whole window would scroll.
  classNames: { base: "min-w-0 m-3 sm:my-3 rounded-[2rem]", closeButton: "end-4 top-4 text-xl" },
} as const;

/** Main action on these screens. Neutral, never the app's pink: warehouse employees read it as an error. */
export const MAIN_BUTTON = "bg-foreground text-background";
