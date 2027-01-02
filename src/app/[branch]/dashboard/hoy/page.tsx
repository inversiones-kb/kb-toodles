"use client";

import AssistantCard from "@/components/assistant/Cards";
import ListenButton from "@/components/assistant/ListenButton";
import MicButton from "@/components/assistant/MicButton";
import Pending from "@/components/assistant/Pending";
import InstallButton from "@/components/general/InstallButton";
import PushToggle from "@/components/general/PushToggle";
import { useAuthStore } from "@/app/context/AuthProvider";
import { authFetch } from "@/lib/auth-fetch";
import { useNavbarStore } from "@/store/navbarStore";
import { BusinessBranch } from "@/types/businessBranch.types";
import { chips, loadAsked, loadChat, type Message, rememberQuestion, saveChat, settle } from "@/utils/chat-storage";
import { caracasDay } from "@/utils/checkout.utils";
import { type AssistantEvent, type ProposalState, proposalNote, replacedBy } from "@/utils/assistant";
import type { TodayItem } from "@/utils/today";
import LogoImage from "@public/logo.svg";
import VoiceCall from "@/components/assistant/VoiceCall";
import CallBlock from "@/components/assistant/CallBlock";
import { Button, Modal, ModalBody, ModalContent, Textarea } from "@heroui/react";
import { IconArrowDown, IconArrowUp, IconBoxSeam, IconCash, IconClipboardList, IconMenu2, IconPencilDollar, IconPencilPlus, IconShoppingCart, IconSparkles, IconTag, IconWaveSine } from "@tabler/icons-react";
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
  const input = useRef<HTMLTextAreaElement>(null);
  // Scrolled up into the history (the last question is below the screen) / away from the top.
  const [away, setAway] = useState(false);
  // The pending list opened over the conversation, so reading it doesn't move her place.
  const [showPending, setShowPending] = useState(false);
  const [calling, setCalling] = useState(false);
  // Set once she scrolls herself, so the opening position stops being corrected.
  const moved = useRef(false);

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

  // Opening the chat shows its end (again once the pending list above has its final height); a new question goes to the top.
  const hasChat = messages.length > 0;
  useEffect(() => {
    const box = scroller.current;
    const content = box?.firstElementChild;
    if (!hasChat || askCount || !box || !content) return;
    // Cards and the pending list settle after the first paint: keep the end in view until she scrolls herself.
    const observer = new ResizeObserver(() => {
      if (!moved.current) box.scrollTo({ top: box.scrollHeight });
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [askCount, hasChat]);
  useEffect(() => {
    if (!hasChat || !askCount) return;
    const frame = requestAnimationFrame(() => lastQuestion.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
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

  // What was said and shown in a call stays in today's chat.
  const onHangUp = (said: Message[]) => {
    setCalling(false);
    if (!said.length) return;
    // A correction made by voice ("no, eran 150") retires the card it corrects, as in writing.
    const before = loadChat(localStorage, today());
    const replaced = replacedBy(before.flatMap((m) => m.cards ?? []), said.flatMap((m) => m.cards ?? []));
    saveChat(localStorage, today(), [...settle(before, replaced, { status: "replaced" }), ...said]);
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

  const watchScroll = () => {
    const box = scroller.current!;
    const last = lastQuestion.current;
    setAway(!!last && last.getBoundingClientRect().top > box.getBoundingClientRect().bottom);
  };
  /** Starts a sentence in the box for her to finish, instead of sending it half done. */
  const begin = (start: string) => {
    setText(start);
    requestAnimationFrame(() => input.current?.focus());
  };
  // What she can do, always in view; what she already asked today is not offered again.
  const doneToday = new Set(messages.filter((m) => m.role === "user").map((m) => m.text));
  const quick = hasChat ? chips(asked).filter((q) => !doneToday.has(q)) : [];
  const STARTERS = [
    { Icon: IconBoxSeam, title: "Ver existencia", text: "¿Cuánto hay de ", send: false },
    { Icon: IconTag, title: "Cambiar precio", text: "Cambia el precio de ", send: false },
    { Icon: IconShoppingCart, title: "Ver faltantes", text: "¿Qué conviene pedir?", send: true },
    { Icon: IconClipboardList, title: "Armar pedido", text: "Prepara un pedido de ", send: false },
    { Icon: IconCash, title: "Ver deudas", text: "¿Cuánto debo?", send: true },
    { Icon: IconPencilDollar, title: "Anotar deuda", text: "Le debo ", send: false },
  ];

  return (
    // data-chat: on phones the layout drops its margins and the bottom bar (see the dashboard layout).
    <main data-chat className="flex h-full flex-col sm:rounded-3xl sm:bg-layer-2">
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 p-3">
        <Button isIconOnly variant="light" radius="full" aria-label="Menú" className="sm:invisible" onPress={() => openMenu(true)}>
          <IconMenu2 size={20} />
        </Button>
        <div className="flex min-w-0 items-center justify-center gap-2">
          <p className="text-sm font-medium leading-tight">Toodles</p>
          {/* While reading an answer, what is pending stays one tap away. */}
          {hasChat && !!pending.items?.length && (
            <button type="button" onClick={() => setShowPending((v) => !v)} aria-expanded={showPending} className="flex min-w-0 max-w-[9rem] cursor-pointer items-center gap-1.5 rounded-full bg-light/[0.08] px-2.5 py-1 text-xs">
              <span className="h-2 w-2 shrink-0 rounded-full bg-error" />
              <span className="truncate">{pending.items.length === 1 ? pending.items[0].title : `${pending.items.length} por revisar`}</span>
            </button>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <InstallButton />
          <PushToggle />
          {messages.length > 0 && (
            <Button isIconOnly variant="light" radius="full" aria-label="Conversación nueva" isDisabled={busy} onPress={clear}>
              <IconPencilPlus size={20} />
            </Button>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
      <Modal isOpen={showPending && !!pending.items?.length} onOpenChange={setShowPending} placement="auto" scrollBehavior="inside" backdrop="blur" classNames={{ base: "bg-layer-3 max-sm:m-0 max-sm:rounded-b-none" }}>
        <ModalContent>
          <ModalBody className="px-4 pb-6 pt-3">
            <span className="mx-auto h-1 w-10 rounded-full bg-light/20 sm:hidden" />
            <Pending items={pending.items ?? []} all />
          </ModalBody>
        </ModalContent>
      </Modal>
      <div ref={scroller} onScroll={watchScroll} onWheel={() => (moved.current = true)} onTouchStart={() => (moved.current = true)} className="min-h-0 flex-1 overflow-y-auto px-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)]" aria-live="polite">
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
          {/* With a conversation going they are a button in the header, and the chat stays clean. */}
          {pending.items && !hasChat && (
            <div className="appear">
              <Pending items={pending.items} />
            </div>
          )}

          {!hasChat && (
            <div className="appear flex flex-col gap-2">
              <p className="text-[15px]">¿Qué quieres hacer?</p>
              <div className="grid grid-cols-2 gap-2">
                {STARTERS.map(({ Icon, title, text, send }) => (
                  <button
                    key={title}
                    type="button"
                    disabled={busy}
                    onClick={() => (send ? ask(text) : begin(text))}
                    className="flex cursor-pointer flex-col items-start gap-1.5 rounded-2xl border border-light/[0.06] bg-light/[0.05] p-3 text-left text-sm transition-colors hover:bg-light/10 disabled:opacity-50"
                  >
                    <Icon size={20} className="shrink-0 text-primary" />
                    <span className="whitespace-nowrap">{title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) =>
            m.call ? (
              // A call is one folded block, where its first turn was.
              messages[i - 1]?.call === m.call ? null : <CallBlock key={i} at={m.call} messages={messages.filter((x) => x.call === m.call)} onProposal={onProposal} />
            ) : m.role === "user" ? (
              <div
                key={i}
                ref={i === lastAsked ? lastQuestion : undefined}
                className={clsx("fadeIn max-w-[85%] self-end rounded-2xl rounded-br-md bg-light/[0.08] px-3.5 py-2 text-sm", i < lastAsked && "opacity-60")}
              >
                {m.text}
              </div>
            ) : (
              <Answer key={i} message={m} latest={i === messages.length - 1} minHeight={i === messages.length - 1 ? room : undefined} onProposal={onProposal} onAsk={ask} />
            ),
          )}
        </div>
      </div>
      {away && (
        <button
          type="button"
          onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })}
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 cursor-pointer whitespace-nowrap items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-medium text-white shadow-lg"
        >
          <IconArrowDown size={14} /> Ir a la última respuesta
        </button>
      )}
      </div>

      <div className="mx-auto w-full max-w-xl shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[...(hasChat ? [{ label: "Cambiar un precio…", run: () => begin("Cambia el precio de ") }, { label: "Preparar un pedido…", run: () => begin("Prepara un pedido de ") }, { label: "Anotar deuda…", run: () => begin("Le debo ") }] : []), ...quick.map((q) => ({ label: q, run: () => ask(q) }))].map(({ label, run }) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={run}
              className="max-w-64 shrink-0 cursor-pointer truncate rounded-full border border-light/10 bg-light/[0.05] px-3.5 py-2 text-xs text-light/80 transition-colors hover:bg-light/10 disabled:opacity-50"
            >
              {label}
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
            ref={input}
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
          {/* With nothing written, the corner starts a voice conversation; once there is text, it sends it. */}
          {text.trim() ? (
            <Button type="submit" isIconOnly color="primary" radius="full" aria-label="Preguntar" isDisabled={busy}>
              <IconArrowUp size={20} />
            </Button>
          ) : (
            <Button isIconOnly color="primary" radius="full" aria-label="Conversar por voz" isDisabled={busy} onPress={() => setCalling(true)}>
              <IconWaveSine size={20} />
            </Button>
          )}
        </form>
      </div>
      {/* «?demo» in the address, on this computer only: the call screen without a call, to design it for free. */}
      {calling && <VoiceCall demo={process.env.NODE_ENV === "development" && window.location.search.includes("demo")} onClose={onHangUp} onProposal={onProposal} />}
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
function Answer({ message: m, latest, minHeight, onProposal, onAsk }: { message: Message; latest: boolean; minHeight?: number; onProposal: (id: string, state: ProposalState) => void; onAsk: (question: string) => void }) {
  const writing = m.step !== undefined;
  // The screenful of room only lasts while the answer is written; then it closes, so a short answer leaves no hole.
  return (
    <div className={clsx("flex flex-col gap-3 transition-[min-height] duration-500", !latest && "opacity-60")} style={{ minHeight: writing ? minHeight : 0 }}>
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
          <AssistantCard card={card} folded={!latest} onProposal={writing ? undefined : onProposal} onAsk={latest && !writing ? onAsk : undefined} />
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

