// The call screen without a call, to design it without spending credits: fixed moments you step through.
// Made-up data; nothing is looked up and the cards cannot be tapped.

import type { Card } from "@/utils/assistant";
import type { Message } from "@/utils/chat-storage";

export type Scene = { name: string; state: "connecting" | "listening" | "thinking" | "speaking" | "asleep" | "failed"; step?: string; error?: string; turns: Message[] };

const debts: Card = { type: "deudas", title: "Cuentas por pagar", total: [{ currency: "USD", amount: 1700 }, { currency: "COP", amount: 850000 }], rows: [{ name: "Mi Angelito", totals: [{ currency: "USD", amount: 1000 }], overdue: true }, { name: "Distribuidora de nombre muy largo C.A.", totals: [{ currency: "USD", amount: 700 }], overdue: false }, { name: "Alquiler", totals: [{ currency: "COP", amount: 850000 }], overdue: false }] };
const payment: Card = { type: "deuda", id: "demo", kind: "abono", creditor: "Mi Angelito", isNew: false, amount: 300, currency: "USD", before: 1000, after: 700, concept: "", date: "2027-01-02", cash: false };

const hers = (text: string): Message => ({ role: "user", text });
const its = (text: string, cards?: Card[]): Message => ({ role: "assistant", text, cards });

export const SCENES: Scene[] = [
  { name: "Conectando", state: "connecting", turns: [] },
  { name: "Escuchando", state: "listening", turns: [] },
  { name: "Pensando", state: "thinking", step: "Revisando las deudas…", turns: [hers("¿Cuánto le debo a Mi Angelito?")] },
  { name: "Respuesta corta", state: "speaking", turns: [hers("¿Cuánto le debo a Mi Angelito?"), its("Le debes mil dólares a Mi Angelito.")] },
  { name: "Respuesta larga", state: "speaking", turns: [hers("¿Cuánto se vendió en diciembre?"), its("Por ahora solo tengo las cifras de Colón, porque el servidor de La Fría no respondió. En Colón entraron en diciembre unos ciento cuarenta y dos millones novecientos veintinueve mil cuatrocientos pesos en efectivo.")] },
  { name: "Por confirmar", state: "speaking", turns: [hers("Hazle un abono de 300 dólares."), its("Preparé un abono de trescientos dólares a Mi Angelito. Toca el botón y quedarías debiendo setecientos.", [payment])] },
  { name: "Varias tarjetas", state: "listening", turns: [hers("Abona 300 a Mi Angelito"), its("Preparé el abono.", [payment]), hers("¿Y cuánto debo en total?"), its("Debes mil setecientos dólares y ochocientos cincuenta mil pesos; la de Mi Angelito está vencida.", [debts])] },
  { name: "En pausa", state: "asleep", turns: [hers("Hazle un abono de 300 dólares."), its("Preparé un abono de trescientos dólares a Mi Angelito.", [payment])] },
  { name: "Error", state: "failed", error: "No se pudo usar el micrófono: revisa el permiso del navegador.", turns: [] },
];
