// What the store administrator can note about a person, and how the app admin reads it when she decides the quincena: grouped by kind and ordered by
// importance (rank 1 first). None of these moves money by itself; the app admin decides.
// `quick` are the usual reasons, one tap for the store administrator (only for bonus so far; add to the others when the owner says which ones are usual).
export const NOTE_KINDS = {
  JUSTIFICATION_SUGGESTION: { rank: 1, title: "Parece ausencia justificada", short: "Justificar", hint: "Faltó o llegó tarde y parece tener una razón válida. La administradora lo revisa antes de cerrar.", placeholder: "Qué razón dio o qué pasó", many: false, quick: [] as string[], placeholderMany: "" },
  BONUS_SUGGESTION: { rank: 2, title: "Merece un bono", short: "Bono", hint: "Hizo un esfuerzo extra (ej. descargar un camión). Puedes marcar a varias personas.", placeholder: "Qué hizo", placeholderMany: "Qué hicieron", many: true, quick: ["Descargó un camión", "Buena atención a un cliente"] as string[] },
  INCIDENT: { rank: 3, title: "Hizo algo mal", short: "Mal", hint: "Algo que salió mal con esa persona.", placeholder: "Qué pasó", many: false, quick: [] as string[], placeholderMany: "" },
  PRAISE: { rank: 4, title: "Hizo algo muy bien", short: "Muy bien", hint: "Algo que hizo especialmente bien. Puedes marcar a varias personas.", placeholder: "Qué hizo", placeholderMany: "Qué hicieron", many: true, quick: [] as string[] },
} as const;
export type NoteKind = keyof typeof NOTE_KINDS;
/** Kinds in order of importance. */
export const NOTE_ORDER = (Object.keys(NOTE_KINDS) as NoteKind[]).sort((a, b) => NOTE_KINDS[a].rank - NOTE_KINDS[b].rank);
export const isNoteKind = (t: string): t is NoteKind => t in NOTE_KINDS;
