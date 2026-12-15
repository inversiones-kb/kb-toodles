/** Lowercase without accents, so "pacheco" finds "Pachéco". */
export const plain = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** True when the query is empty or appears in any of the given fields (Firestore only matches whole values, so lists filter in the browser). */
export const matchesSearch = (query: string | undefined, ...fields: unknown[]) => {
  const q = plain(query).trim();
  return !q || plain(fields.join(" ")).includes(q);
};
