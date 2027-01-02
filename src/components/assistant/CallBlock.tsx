"use client";

import AssistantCard from "@/components/assistant/Cards";
import Slide from "@/components/assistant/Slide";
import type { ProposalState } from "@/utils/assistant";
import { isProposal, type Message } from "@/utils/chat-storage";
import { IconChevronDown, IconPhone } from "@tabler/icons-react";
import clsx from "clsx";
import { useState } from "react";

/** A voice call in the written chat: one line, with what it proposed in sight; tapping it shows what was said. */
export default function CallBlock({ at, messages, onProposal }: { at: number; messages: Message[]; onProposal: (id: string, state: ProposalState) => void }) {
  const [open, setOpen] = useState(false);
  const time = new Date(at).toLocaleTimeString("es-VE", { timeZone: "America/Caracas", hour: "numeric", minute: "2-digit" });
  const first = messages.find((m) => m.role === "user")?.text;
  const proposals = messages.flatMap((m) => (m.cards ?? []).filter(isProposal));
  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-2 rounded-2xl bg-light/[0.05] px-3.5 py-2.5 text-left text-xs">
        <IconPhone size={16} className="shrink-0 text-primary" />
        <span className="shrink-0 font-medium">Llamada · {time}</span>
        <span className="min-w-0 flex-1 truncate text-soft-light">{first}</span>
        <IconChevronDown size={14} className={clsx("shrink-0 text-soft-light transition-transform", open && "rotate-180")} />
      </button>
      <Slide open={open}>
        <div className="flex flex-col gap-3 pt-3">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-light/[0.08] px-3.5 py-2 text-sm">
                {m.text}
              </div>
            ) : (
              <div key={i} className="flex flex-col gap-3">
                <p className="text-[15px] leading-relaxed text-light/85">{m.text}</p>
                {m.cards?.filter((c) => !isProposal(c)).map((card, j) => <AssistantCard key={j} card={card} folded />)}
              </div>
            ),
          )}
        </div>
      </Slide>
      {/* Always in sight: a change she has not confirmed must not hide inside a folded call. */}
      {proposals.map((card, i) => (
        <div key={"id" in card ? card.id : i} className="pt-3">
          <AssistantCard card={card} onProposal={onProposal} />
        </div>
      ))}
    </div>
  );
}
