export type NoteRow = { number: string; date: string; note: string; usd: number; code: string; qty: number };
export type ReceptionNote = { number: string; date: string; note: string; usd: number; products: number };

/**
 * The notes of ADN that are this order's. A product can be in notes of other purchases, so the quantities decide: a note
 * with every product in the order's quantity is the one; else those with some quantity equal (it came in parts); and
 * when no quantity matches (typed differently), every note with a product of it, the fullest first.
 */
export function orderNotes(rows: NoteRow[], wanted: { code: string; qty: number }[]): ReceptionNote[] {
  const qty = new Map(wanted.map((w) => [w.code, w.qty]));
  const notes = new Map<string, ReceptionNote & { same: number }>();
  for (const { code, qty: got, ...head } of rows) {
    const note = notes.get(head.number) ?? { ...head, products: 0, same: 0 };
    note.products += 1;
    if (qty.get(code) === Number(got)) note.same += 1;
    notes.set(head.number, note);
  }
  const all = [...notes.values()].sort((a, b) => b.same - a.same || b.products - a.products || b.date.localeCompare(a.date));
  const full = all.filter((n) => n.same === qty.size);
  const some = all.filter((n) => n.same > 0);
  return (full.length ? full : some.length ? some : all).slice(0, 8).map(({ number, date, note, usd, products }) => ({ number, date, note, usd, products }));
}
