import assert from "node:assert/strict";
import test from "node:test";
import { chips, forgetChat, loadAsked, loadChat, recap, rememberQuestion, saveChat } from "./chat-storage";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

test("the chat is only today's", () => {
  const store = memory();
  saveChat(store, "2026-12-08", [{ role: "user", text: "hola" }]);
  assert.equal(loadChat(store, "2026-12-08").length, 1);
  assert.deepEqual(loadChat(store, "2026-12-09"), []);
});

test("recent questions come first, without repeats or follow-ups, and logout forgets", () => {
  const store = memory();
  rememberQuestion(store, "¿Cuánto queda de foamis?");
  rememberQuestion(store, "¿y en Colón?");
  rememberQuestion(store, "como van las cajas?");
  assert.deepEqual(loadAsked(store), ["como van las cajas?", "¿Cuánto queda de foamis?"]);
  const shown = chips(loadAsked(store));
  assert.equal(shown[0], "como van las cajas?");
  assert.ok(!shown.includes("¿Cómo van las cajas?"));
  forgetChat(store);
  assert.deepEqual(loadAsked(store), []);
});

test("a follow-up never becomes a quick question, not even one saved before", () => {
  assert.ok(!chips(["¿y desde la semana pasada hasta hoy?", "y en la otra tienda cuánto?"]).some((q) => /semana pasada|otra tienda/.test(q)));
});

test("recap keeps the newest turns and skips failed ones", () => {
  const messages = [
    { role: "user" as const, text: "¿cuánto foami azul queda?" },
    { role: "assistant" as const, text: "429 en Colón." },
    { role: "assistant" as const, text: "No pude responder.", failed: true },
  ];
  assert.equal(recap(messages), "Ella: ¿cuánto foami azul queda?\nTú: 429 en Colón.");
  assert.equal(recap(messages, 1), "Tú: 429 en Colón.");
  assert.equal(recap(messages, 8, 8), "n Colón.");
});
