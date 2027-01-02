import clsx from "clsx";

/** Opens and closes by height, without measuring: a grid row from 0 to its content. Closed, it is out of reach. */
export default function Slide({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div inert={!open} className={clsx("grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
