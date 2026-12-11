"use client";

import AssistantCard from "@/components/assistant/Cards";
import ListenButton from "@/components/assistant/ListenButton";
import MicButton from "@/components/assistant/MicButton";
import Pending from "@/components/assistant/Pending";
import PushToggle from "@/components/general/PushToggle";
import { useAuthStore } from "@/app/context/AuthProvider";
import { authFetch } from "@/lib/auth-fetch";
import { useNavbarStore } from "@/store/navbarStore";
import { BUSINESS_BRANCH_MAP, BusinessBranch } from "@/types/businessBranch.types";
import { chips, loadAsked, loadChat, type Message, rememberQuestion, saveChat } from "@/utils/chat-storage";
import { caracasDay } from "@/utils/checkout.utils";
import { type AssistantEvent, type ProposalState, proposalNote, replacedBy } from "@/utils/assistant";
import type { TodayItem } from "@/utils/today";
import LogoImage from "@public/logo.svg";
import { Button, Textarea } from "@heroui/react";
import { IconArrowUp, IconMenu2, IconPencilPlus, IconSparkles } from "@tabler/icons-react";
import clsx from "clsx";
import Image from "next/image";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const greeting = () => {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Caracas", hour: "numeric", hour12: false }).format(new Date()));
  return hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
};
const today = () => caracasDay(new Date());

/** Records what happened to proposed changes in today's chat. */
const settle = (messages: Message[], ids: string[], state: ProposalState): Message[] =>
  messages.map((m) => (m.cards ? { ...m, cards: m.cards.map((c) => ((c.type === "propuesta" || c.type === "precio") && ids.includes(c.id) ? { ...c, ...state } : c)) } : m));

// The answer being written lives here, so it survives going to another screen and back.
let live: Message | null = null;
let asks = 0;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((sync) => sync());

/** One JSON per line, as the server writes them. */
async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: AssistantEvent) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
    pending = lines.pop()!;
    for (const line of lines) if (line) onEvent(JSON.parse(line) as AssistantEvent);
  }
}

/** The admin's home: a chat that opens with what needs attention. */
export default function HomeChatPage() {
  const branch = useParams<{ branch: BusinessBranch }>().branch;
  const name = useAuthStore((s) => s.user?.name)?.split(" ")[0];
  const openMenu = useNavbarStore((s) => s.setMenuOpen);
  const [pending, setPending] = useState<{ items?: TodayItem[]; error?: string }>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [askCount, setAskedCount] = useState(0);
  const [wake, setWake] = useState(0);
  const [room, setRoom] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lastQuestion = useRef<HTMLDivElement>(null);

  // Today's chat from this device; again when the app comes back to the front (it may be a new day).
  useEffect(() => {
    const sync = () => {
      const saved = loadChat(localStorage, today());
      setMessages(live ? [...saved, live] : saved);
      setAsked(loadAsked(localStorage));
      setBusy(!!live);
      setAskedCount(asks);
    };
    const front = () => {
      if (document.visibilityState !== "visible") return;
      sync();
      setWake((n) => n + 1);
    };
    sync();
    listeners.add(sync);
    document.addEventListener("visibilitychange", front);
    return () => {
      listeners.delete(sync);
      document.removeEventListener("visibilitychange", front);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    authFetch(`/api/today?branch=${branch}`)
      .then((r) => r.json())
      .then((d) => alive && setPending(d.success ? { items: d.items } : { error: d.message }))
      .catch(() => alive && setPending({ error: "Error de red" }));
    return () => {
      alive = false;
    };
  }, [branch, wake]);

  // The last answer is given a screenful, so the question can go to the top and nothing jumps afterwards.
  useEffect(() => {
    const element = scroller.current!;
    const observer = new ResizeObserver(() => setRoom(Math.max(0, element.clientHeight - 120)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Only a new question (or opening the chat) moves the screen; the answer grows in place.
  const hasChat = messages.length > 0;
  useEffect(() => {
    if (!hasChat) return;
    const frame = requestAnimationFrame(() => lastQuestion.current?.scrollIntoView({ block: "start", behavior: askCount ? "smooth" : "auto" }));
    return () => cancelAnimationFrame(frame);
  }, [askCount, hasChat]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || live) return;
    const next: Message[] = [...loadChat(localStorage, today()).filter((m) => !m.failed), { role: "user", text: q }];
    live = { role: "assistant", text: "", cards: [], step: "Pensando…" };
    asks++;
    saveChat(localStorage, today(), next);
    setAsked(rememberQuestion(localStorage, q));
    setText("");
    publish();

    let reply: Message = { role: "assistant", text: "No pude responder.", failed: true };
    try {
      const res = await authFetch("/api/assistant", {
        method: "POST",
        // Only the last turns: enough for "¿y en Colón?" without paying for the whole chat.
        body: JSON.stringify({ messages: next.slice(-7).map((m) => ({ role: m.role, text: m.text.slice(0, 1400) + proposalNote(m.cards).slice(0, 600) })) }),
      });
      if (!res.ok || !res.body) reply.text = (await res.json().catch(() => null))?.message ?? reply.text;
      else {
        await readEvents(res.body, (event) => {
          const current = live!;
          if (event.type === "done") reply = { role: "assistant", text: event.text, cards: current.cards };
          else if (event.type === "error") reply.text = event.message;
          else {
            live =
              event.type === "step"
                ? { ...current, step: event.label }
                : event.type === "card"
                  ? { ...current, cards: [...(current.cards ?? []), event.card] }
                  : { ...current, text: event.text };
            publish();
          }
        });
      }
    } catch {
      reply = { role: "assistant", text: "Error de red. Revisa la conexión.", failed: true };
    }
    live = null;
    const before = loadChat(localStorage, today());
    const replaced = replacedBy(before.flatMap((m) => m.cards ?? []), reply.cards);
    saveChat(localStorage, today(), [...settle(before, replaced, { status: "replaced" }), reply]);
    publish();
  };

  const onProposal = (id: string, state: ProposalState) => {
    saveChat(localStorage, today(), settle(loadChat(localStorage, today()), [id], state));
    publish();
  };

  // Deleting is one tap, so it can be taken back for a few seconds.
  const clear = () => {
    const before = loadChat(localStorage, today());
    saveChat(localStorage, today(), []);
    publish();
    toast("Chat borrado", {
      position: "top-center",
      duration: 6000,
      action: {
        label: "Deshacer",
        onClick: () => {
          saveChat(localStorage, today(), [...before, ...loadChat(localStorage, today())]);
          publish();
        },
      },
    });
  };

  const lastAsked = messages.map((m) => m.role).lastIndexOf("user");

  return (
    // data-chat: on phones the layout drops its margins and the bottom bar (see the dashboard layout).
    <main data-chat className="flex h-full flex-col sm:rounded-3xl sm:bg-layer-2">
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 p-3">
        <Button isIconOnly variant="light" radius="full" aria-label="Menú" className="sm:invisible" onPress={() => openMenu(true)}>
          <IconMenu2 size={20} />
        </Button>
        <p className="text-center text-sm font-medium leading-tight">
          Toodles
          <span className="block text-xs font-normal text-soft-light">{BUSINESS_BRANCH_MAP[branch].title}</span>
        </p>
        <div className="flex justify-end gap-2">
          <PushToggle />
          {messages.length > 0 && (
            <Button isIconOnly variant="light" radius="full" aria-label="Conversación nueva" isDisabled={busy} onPress={clear}>
              <IconPencilPlus size={20} />
            </Button>
          )}
        </div>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)]" aria-live="polite">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-5 pb-6">
          <div className="flex items-center gap-3 pt-2">
            <Image src={LogoImage} alt="" width={40} height={40} className="h-auto w-9" />
            <h1 className="text-xl font-medium">
              {greeting()}
              {name ? `, ${name}` : ""}
            </h1>
          </div>
          {pending.error && <p className="text-sm text-error">{pending.error}</p>}
          {!pending.items && !pending.error && <Status label="Revisando lo de ayer…" />}
          {pending.items && (
            <div className="appear">
              <Pending items={pending.items} />
            </div>
          )}

          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} ref={i === lastAsked ? lastQuestion : undefined} className="fadeIn max-w-[85%] self-end rounded-2xl rounded-br-md bg-light/[0.08] px-3.5 py-2 text-sm">
                {m.text}
              </div>
            ) : (
              <Answer key={i} message={m} minHeight={i === messages.length - 1 ? room : undefined} onProposal={onProposal} />
            ),
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-xl shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none]">
          {chips(asked).map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => ask(q)}
              className="shrink-0 cursor-pointer rounded-full bg-light/[0.05] px-3.5 py-2 text-xs text-soft-light transition-colors hover:bg-light/10 disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2 rounded-[1.75rem] bg-light/[0.07] p-1.5 pl-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask(text);
          }}
        >
          <Textarea
            aria-label="Tu pregunta"
            placeholder="Pregunta algo…"
            value={text}
            onValueChange={setText}
            maxLength={500}
            minRows={1}
            maxRows={4}
            enterKeyHint="send"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              ask(text);
            }}
            classNames={{
              inputWrapper: "min-h-10 !bg-transparent px-0 shadow-none",
              input: "text-base",
            }}
          />
          {/* What was said lands in the box: she reads it before sending. */}
          <MicButton isDisabled={busy} onText={(said) => setText((t) => `${t} ${said}`.trim().slice(0, 500))} />
          {/* The brand color only once there is something to send. */}
          <Button type="submit" isIconOnly color={text.trim() ? "primary" : "default"} radius="full" aria-label="Preguntar" isDisabled={busy || !text.trim()}>
            <IconArrowUp size={20} />
          </Button>
        </form>
      </div>
    </main>
  );
}

/** What it is doing, in the place where the answer will be written. */
const Status = ({ label }: { label: string }) => (
  <p key={label} className="appear flex items-center gap-2 text-sm text-soft-light">
    <IconSparkles size={16} className="animate-pulse motion-reduce:animate-none" />
    {label}
  </p>
);

/** The same block while it is written and once done, so nothing is swapped under her eyes. */
function Answer({ message: m, minHeight, onProposal }: { message: Message; minHeight?: number; onProposal: (id: string, state: ProposalState) => void }) {
  const writing = m.step !== undefined;
  return (
    <div className="flex flex-col gap-3" style={{ minHeight }}>
      {/* Room for the text is held while writing, so the cards below don't get pushed around. */}
      <div className={clsx("transition-[min-height] duration-500", writing ? "min-h-24" : "min-h-0")}>
        {m.text ? (
          <p className={clsx("whitespace-pre-line text-[15px] leading-relaxed", m.failed ? "text-error" : "text-light/85")}>
            {m.text.split(/(?<=[.!?]\s)/).map((sentence, i) => (
              <span key={i} className="appear">
                {sentence}
              </span>
            ))}
          </p>
        ) : (
          <Status label={m.step ?? "Pensando…"} />
        )}
      </div>
      {m.cards?.map((card, i) => (
        <div key={i} className="fadeIn">
          <AssistantCard card={card} onProposal={writing ? undefined : onProposal} />
        </div>
      ))}
      {!writing && !m.failed && (
        <div className="appear">
          <ListenButton text={m.text} />
        </div>
      )}
    </div>
  );
}

