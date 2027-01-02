import { type Card, proposalNote, type ProposalState } from "./assistant";

// The chat lives on her device and only for the day: yesterday's stock and cash figures would read as
// current. What carries over is her questions, to ask again and get fresh data.

export type Message = { role: "user" | "assistant"; text: string; cards?: Card[]; failed?: boolean; /** Said in a voice call: when it started. Its turns are shown folded together. */ call?: number; /** Only while being answered: what is being looked up. */ step?: string };

const CHAT = "toodles-chat";
const ASKED = "toodles-asked";
const KEEP_MESSAGES = 20;
export const SUGGESTIONS = ["¿Cómo van las cajas?", "¿Cuánto ha entrado hoy?", "¿Qué conviene pedir?", "¿Qué productos tienen stock bajo?", "¿Qué pedidos están pendientes?", "¿Cuánto debo?"];
const CHIPS = 6;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const read = <T>(store: Store, key: string): T | null => {
  try {
    return JSON.parse(store.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};
// A full or blocked storage only costs the history, never the answer on screen.
const write = (store: Store, key: string, value: unknown) => {
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {}
};

export function loadChat(store: Store, today: string): Message[] {
  const saved = read<{ day: string; messages: Message[] }>(store, CHAT);
  return saved?.day === today ? saved.messages : [];
}
export const saveChat = (store: Store, today: string, messages: Message[]) => write(store, CHAT, { day: today, messages: messages.slice(-KEEP_MESSAGES) });

const key = (q: string) => q.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").replace(/\p{M}/gu, "").toLowerCase();

// Follow-ups ("¿y en Colón?", "y desde la semana pasada?") and very short ones are useless on their own.
const standsAlone = (q: string) => q.length >= 15 && !/^\W*y\s/i.test(q);

export const loadAsked = (store: Store) => read<string[]>(store, ASKED) ?? [];
export function rememberQuestion(store: Store, question: string) {
  if (standsAlone(question)) write(store, ASKED, [question, ...loadAsked(store).filter((q) => key(q) !== key(question))].slice(0, 4));
  return loadAsked(store);
}

/** Her latest questions first, then the usual ones. */
export function chips(asked: string[]): string[] {
  const seen = new Set<string>();
  return [...asked.filter(standsAlone), ...SUGGESTIONS].filter((q) => !seen.has(key(q)) && !!seen.add(key(q))).slice(0, CHIPS);
}

export function forgetChat(store: Store) {
  store.removeItem(CHAT);
  store.removeItem(ASKED);
}

/** The last turns of today's chat in a few lines, so a new voice call can follow the thread. Newest kept if too long. */
export const recap = (messages: Message[], turns = 8, max = 1500) =>
  messages
    .filter((m) => !m.failed && m.text)
    .slice(-turns)
    .map((m) => `${m.role === "user" ? "Ella" : "Tú"}: ${m.text.replace(/\s+/g, " ").slice(0, 300)}${proposalNote(m.cards).slice(0, 300)}`)
    .join("\n")
    .slice(-max);

/** Records what happened to proposed changes. */
export const settle = (messages: Message[], ids: string[], state: ProposalState): Message[] =>
  messages.map((m) => (m.cards ? { ...m, cards: m.cards.map((c) => ((c.type === "propuesta" || c.type === "precio" || c.type === "precios" || c.type === "deuda") && ids.includes(c.id) ? { ...c, ...state } : c)) } : m));

/** A card that proposes a change, whatever became of it; one that a correction replaced no longer counts. */
export const isProposal = (card: Card) => (card.type === "propuesta" || card.type === "precio" || card.type === "precios" || card.type === "deuda") && card.status !== "replaced";
