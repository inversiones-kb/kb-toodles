"use client";

import Caption from "@/components/assistant/Caption";
import AssistantCard from "@/components/assistant/Cards";
import { SCENES } from "@/components/assistant/voice-demo";
import VoiceFace from "@/components/assistant/VoiceFace";
import { authFetch } from "@/lib/auth-fetch";
import { type ProposalState, replacedBy, stepLabel } from "@/utils/assistant";
import { isProposal, loadChat, type Message, recap, settle } from "@/utils/chat-storage";
import { caracasDay } from "@/utils/checkout.utils";
import { VOICE_GREETING } from "@/utils/speech";
import { Button } from "@heroui/react";
import { IconChevronLeft, IconChevronRight, IconMicrophone, IconMicrophoneOff, IconPhoneOff } from "@tabler/icons-react";
import clsx from "clsx";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useEffect, useRef, useState } from "react";

// Every open second is paid, so the connection sleeps when nothing is happening; the screen and its cards stay, and a
// tap on the face connects again with the thread of what was said.
const MAX_MS = 10 * 60_000;
// Their silence past 10 s is billed at 5% (measured 2027-01-02: 138 s of a mostly silent call cost 341 credits, a
// talking one 400 a minute), so it waits connected: answering at once is worth the cent or two.
const IDLE_MS = 2 * 60_000;
/** How sure the provider's voice detector must be that someone is talking to keep it awake. */
const VOICE = 0.6;

/** How loud, from 0 to 1, as the orb shows it: voices come in low, so they are lifted, and it falls back gently. */
const swell = (orb: HTMLElement, volume: number) => {
  const last = Number(orb.style.getPropertyValue("--level")) || 0;
  orb.style.setProperty("--level", String(Math.max(Math.min(1, Math.sqrt(Math.max(0, volume)) * 1.4), last * 0.86).toFixed(3)));
};

type State = "connecting" | "listening" | "thinking" | "speaking" | "asleep" | "failed";
const LABEL: Record<State, string> = { connecting: "Conectando…", listening: "Te escucho", thinking: "Pensando…", speaking: "Hablando", asleep: "En pausa: toca la carita para seguir", failed: "Sin conexión: toca la carita para reintentar" };

/** A live conversation over the chat. On hanging up, what was said and shown is handed back to be kept there. */
export default function VoiceCall({ demo, onClose, onProposal }: { demo?: boolean; onClose: (said: Message[]) => void; onProposal: (id: string, state: ProposalState) => void }) {
  const [state, setState] = useState<State>("connecting");
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [turns, setTurns] = useState<Message[]>([]);
  const log = useRef<Message[]>([]);
  const [seconds, setSeconds] = useState(0);
  /** The connection in use; null while asleep. A new number opens a new one. */
  const [live, setLive] = useState<number | null>(0);
  const opened = useRef(0);
  /** Seconds of the connections already closed: the clock only counts what is paid. */
  const spent = useRef(0);
  const [scene, setScene] = useState(0);
  const orb = useRef<HTMLDivElement>(null);
  /** Something happened: the wait before sleeping starts over. */
  const touch = useRef(() => {});
  const startedAt = useRef(Date.now());
  const done = useRef(onClose);
  const hung = useRef(false);

  const hangUp = () => {
    if (hung.current) return;
    hung.current = true;
    done.current(
      (demo ? [] : log.current)
        .filter((t) => t.text || t.cards?.length)
        .map(({ role, text, cards }) => ({ role, text: text || "Esto es lo que encontré.", call: startedAt.current, ...(cards && { cards }) })),
    );
  };

  const sleep = () => {
    orb.current?.style.setProperty("--level", "0");
    setStep("");
    setState("asleep");
    setLive(null);
  };
  const wake = () => {
    setError("");
    setState("connecting");
    setLive(++opened.current);
  };

  // A tap on a card during the call. The chat is told too: the call may have ended while it was saving.
  const settled = (id: string, state: ProposalState) => {
    log.current = settle(log.current, [id], state);
    setTurns(log.current);
    onProposal(id, state);
  };

  useEffect(() => {
    if (!demo) return;
    const now = SCENES[scene];
    setState(now.state);
    setStep(now.step ?? "");
    setError(now.error ?? "");
    setTurns(now.turns);
    // A made-up voice, with syllables and pauses, so the orb can be judged.
    let frame = 0;
    const tick = (t: number) => {
      const talking = now.state === "speaking" || now.state === "listening";
      if (orb.current) swell(orb.current, talking && Math.sin(t / 900) > -0.6 ? Math.abs(Math.sin(t / 130) * Math.sin(t / 310)) * 0.5 : 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [demo, scene]);

  useEffect(() => {
    if (demo || live === null) return;
    const started = Date.now();
    let frame = 0;
    let alive = true;
    let call: { endSession: () => Promise<void> } | null = null;
    let idle: ReturnType<typeof setTimeout>;
    const limit = setTimeout(sleep, MAX_MS);
    // Another tab or app does not pause it, so they can do something else meanwhile (owner decision 2027-01-02): the
    // silence wait and the limit above bound what it costs.
    // On their phone the player dies as the call opens (decode error while the audio device is set up) and stays
    // paused for good, with the sound still arriving: it is started again with the same stream.
    let revived = 0;
    const revive = ({ target }: Event) => {
      if (!(target instanceof HTMLAudioElement) || !(target.srcObject instanceof MediaStream) || revived >= 5) return;
      revived++;
      setTimeout(() => {
        if (!alive || !(target.srcObject instanceof MediaStream)) return;
        target.srcObject = new MediaStream(target.srcObject.getTracks());
        target.play().catch(() => {});
      }, 300);
    };
    // Media errors do not bubble, and the library makes its own element: they are caught on the way down.
    document.addEventListener("error", revive, true);
    // Only quiet while nobody has the floor counts: a slow lookup or a long answer is not silence.
    let looking = false;
    let playing = false;
    const awake = () => {
      // A lookup that ends after it went to sleep must not start a timer for the next connection.
      if (!alive) return;
      clearTimeout(idle);
      idle = setTimeout(() => (looking || playing ? awake() : sleep()), IDLE_MS);
    };
    // Only once connected: the wait does not run while it is still connecting.
    touch.current = () => call && awake();

    const update = (change: (all: Message[]) => Message[]) => {
      log.current = change(log.current);
      setTurns(log.current);
    };
    /** Adds to the answer being given, opening it if the last thing was hers. */
    const answer = (add: (turn: Message) => Message) =>
      update((all) => {
        const last = all.at(-1);
        return last?.role === "assistant" ? [...all.slice(0, -1), add(last)] : [...all, add({ role: "assistant", text: "" })];
      });

    /** One lookup, whoever asked for it: its cards go on screen and what it found goes back to the model. */
    const search = async (name: string, args: unknown): Promise<unknown> => {
      try {
        setStep(stepLabel(name));
        const data = await (await authFetch("/api/assistant/voice/tool", { method: "POST", body: JSON.stringify({ name, args }) })).json();
        if (data.success) {
          if (data.cards.length) {
            update((all) => settle(all, replacedBy(all.flatMap((m) => m.cards ?? []), data.cards), { status: "replaced" }));
            answer((t) => ({ ...t, cards: [...(t.cards ?? []), ...data.cards] }));
          }
          return data.output;
        }
      } catch {}
      return { problema: "La consulta falló." };
    };

    // ElevenLabs runs the call with its own library; we answer its lookups and write down what is said.
    const connect = async () => {
      // Development mounts twice: the discarded run must not open (and count) a call.
      await Promise.resolve();
      if (!alive) return;
      const session = await (await authFetch("/api/assistant/voice", { method: "POST" })).json();
      if (!session.success) throw new Error(session.message);
      const { Conversation } = await import("@elevenlabs/client");
      if (!alive) return;
      const conversation = await Conversation.startSession({
        conversationToken: session.key,
        connectionType: "webrtc",
        // Calls are short on purpose, so each one is told what was being talked about.
        dynamicVariables: { fechas: session.dates, conversacion: recap([...loadChat(localStorage, caracasDay(new Date())), ...log.current.filter((t) => t.text || t.cards?.length)]) || "Nada todavía." },
        clientTools: Object.fromEntries(
          (session.tools as string[]).map((name) => [
            name,
            async (args: unknown) => {
              looking = true;
              setState("thinking");
              const found = await search(name, args);
              looking = false;
              setStep("");
              awake();
              return JSON.stringify(found);
            },
          ]),
        ),
        // Her voice counts while she is still talking, not only once the sentence is written down.
        onVadScore: ({ vadScore }) => vadScore > VOICE && awake(),
        onMessage: ({ message, source }) => {
          // "..." is the provider's way of saying nobody spoke: nothing to show, and not activity.
          if (!alive || (source === "user" && /^[.…\s]*$/.test(message))) return;
          awake();
          // The greeting is only there to be heard: it is not part of what was said.
          if (source !== "user" && message.trim() === VOICE_GREETING) return;
          if (source === "user") {
            update((all) => [...all, { role: "user", text: message }]);
            setState("thinking");
          } else answer((t) => ({ ...t, text: `${t.text} ${message}`.trim() }));
        },
        onModeChange: ({ mode }) => {
          if (!alive) return;
          playing = mode === "speaking";
          setState(mode);
          awake();
        },
        onDisconnect: () => alive && sleep(),
        onError: (message) => console.error("Voice", message),
      });
      if (!alive) return void conversation.endSession();
      call = conversation;
      setState("listening");
      awake();
      const voice = conversation as unknown as { getInputVolume(): number; getOutputVolume(): number };
      // The orb moves with whoever is talking.
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const tick = () => {
        const level = playing ? voice.getOutputVolume() : voice.getInputVolume();
        if (orb.current && !still) swell(orb.current, level);
        setSeconds(Math.floor(spent.current + (Date.now() - started) / 1000));
        frame = requestAnimationFrame(tick);
      };
      tick();
    };

    connect().catch((e) => {
      if (!alive) return;
      setState("failed");
      // The library asks for the microphone itself.
      setError(e instanceof DOMException ? "No se pudo usar el micrófono: revisa el permiso del navegador." : e instanceof Error ? e.message : "Error de red");
    });

    return () => {
      alive = false;
      touch.current = () => {};
      document.removeEventListener("error", revive, true);
      clearTimeout(limit);
      clearTimeout(idle);
      cancelAnimationFrame(frame);
      if (!call) return;
      call.endSession().catch(() => {});
      const lasted = (Date.now() - started) / 1000;
      spent.current += lasted;
      authFetch("/api/assistant/voice", { method: "PUT", body: JSON.stringify({ voice_seconds: Math.round(lasted) }), keepalive: true }).catch(() => {});
    };
  }, [live]);

  // Only what is worth looking at: the last thing said, the cards of this answer and whatever waits for her tap.
  const heard = turns.findLast((t) => t.role === "user")?.text;
  const reply = turns.at(-1)?.role === "assistant" ? turns.at(-1) : undefined;
  const cards = [...turns.flatMap((t) => (t === reply ? [] : (t.cards ?? []).filter(isProposal))), ...(reply?.cards ?? [])];
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const line = reply?.text || (state === "thinking" ? step || LABEL.thinking : "");
  const resting = state === "asleep" || state === "failed";

  // What is being looked up changes the sentence; an answer growing word by word is still the same sentence.
  const lineKey = state === "thinking" && !reply?.text ? `step:${line}` : `turn:${turns.length}:${!!reply?.text}`;

  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.28, ease: "easeOut" }}>
    <div role="dialog" aria-label="Conversación por voz" onPointerDown={() => touch.current()} className="fadeIn fixed inset-0 z-50 flex flex-col overflow-hidden bg-background">
      {/* The glow: the app's color rising from below, brighter while it talks. */}
      <div aria-hidden className={clsx("pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-primary/40 via-primary/10 to-transparent transition-opacity duration-700", state === "speaking" ? "opacity-100" : "opacity-50")} />

      <div className="relative mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="shrink-0 text-center">
          <p className="text-sm text-soft-light">Toodles</p>
          <p className="text-xs tabular-nums text-soft-light/70">{clock}</p>
          {demo && (
            <div className="mt-1 inline-flex items-center rounded-full border border-warning/40 text-xs text-warning">
              {([-1, 1] as const).map((way) => (
                <button key={way} type="button" aria-label={way < 0 ? "Anterior" : "Siguiente"} onClick={() => setScene((n) => (n + way + SCENES.length) % SCENES.length)} className={clsx("cursor-pointer px-3 py-1.5", way > 0 && "order-last")}>
                  {way < 0 ? <IconChevronLeft size={16} /> : <IconChevronRight size={16} />}
                </button>
              ))}
              {/* Fixed width, so the arrows stay under the finger. */}
              <span className="w-40">
                {scene + 1}/{SCENES.length} · {SCENES[scene].name}
              </span>
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-3 [scrollbar-width:none]">
          {/* Everything glides to its new place; what leaves fades out before the next thing comes in. */}
          <motion.div layout="position" className="my-auto flex flex-col gap-3">
            <motion.div layout="position" className="flex flex-col items-center gap-2 text-center">
              {state === "failed" ? (
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-error">{error}</motion.p>
              ) : (
                <>
                  <AnimatePresence mode="wait" initial={false}>
                    {!!heard && (
                      <motion.p key={heard} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="line-clamp-2 text-sm text-soft-light">
                        “{heard}”
                      </motion.p>
                    )}
                  </AnimatePresence>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={lineKey}
                      aria-live="polite"
                      initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
                      className={clsx("font-medium", cards.length ? "text-base" : "text-2xl leading-snug", !line && "text-light/60", state === "thinking" && !reply?.text && "bg-[linear-gradient(90deg,hsl(var(--heroui-foreground)/0.35)_35%,hsl(var(--heroui-foreground))_50%,hsl(var(--heroui-foreground)/0.35)_65%)] bg-[length:200%_100%] bg-clip-text text-transparent [animation:voice-shine_1.8s_linear_infinite] motion-reduce:[animation:none]")}
                    >
                      {reply?.text ? <Caption text={reply.text} speaking={state === "speaking"} /> : line || (heard ? "" : state === "connecting" ? LABEL.connecting : "Dime qué necesitas")}
                    </motion.p>
                  </AnimatePresence>
                </>
              )}
            </motion.div>
            <AnimatePresence mode="popLayout" initial={false}>
              {cards.map((card, i) => (
                <motion.div key={"id" in card ? card.id : `${card.type}${i}`} layout="position" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} inert={demo}>
                  <AssistantCard card={card} onProposal={settled} />
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        </div>

        <div className={clsx("flex shrink-0 flex-col items-center gap-2", cards.length ? "py-2" : "pb-8")}>
          <button type="button" aria-label="Seguir hablando" disabled={!resting || demo} onClick={wake} className="rounded-full enabled:cursor-pointer">
            <VoiceFace ref={orb} state={state} small={!!cards.length} />
          </button>
          {/* Thinking is already said in big letters; the line keeps its place so nothing jumps. */}
          <p className={clsx("text-xs text-soft-light", state === "thinking" && "invisible")}>{LABEL[state]}</p>
        </div>
      </div>

      <div className="relative flex shrink-0 items-center justify-center gap-6 px-4 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <Button isIconOnly radius="full" variant="flat" className="h-14 w-14" aria-label={resting ? "Encender el micrófono" : "Pausar"} isDisabled={state === "connecting" || demo} onPress={resting ? wake : sleep}>
          {resting ? <IconMicrophoneOff size={24} /> : <IconMicrophone size={24} />}
        </Button>
        <Button isIconOnly radius="full" color="danger" className="h-16 w-16" aria-label={state === "failed" ? "Cerrar" : "Colgar"} onPress={hangUp}>
          <IconPhoneOff size={28} />
        </Button>
        {/* Keeps the hang-up button in the middle. */}
        <span className="w-14" />
      </div>
    </div>
    </MotionConfig>
  );
}
