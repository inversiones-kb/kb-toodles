import type { Card } from "./assistant";

// The chat lives on her device and only for the day: yesterday's stock and cash figures would read as
// current. What carries over is her questions, to ask again and get fresh data.

export type Message = { role: "user" | "assistant"; text: string; cards?: Card[]; failed?: boolean; /** Only while being answered: what is being looked up. */ step?: string };

const CHAT = "toodles-chat";
const ASKED = "toodles-asked";
const KEEP_MESSAGES = 20;
export const SUGGESTIONS = ["¿Cómo van las cajas?", "¿Cuánto ha entrado hoy?", "¿Qué conviene pedir?", "¿Qué productos tienen stock bajo?", "¿Qué pedidos están pendientes?"];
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
