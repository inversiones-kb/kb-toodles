/** "Fila 3", "Ref. AB-12", "Hoja 2 · Fila 3". Readings made before the row was saved carry it at the end of the row id. */
export function invoicePlace(source: { invoice: string; id: string; row?: number; ref?: string } | undefined, pages: string[]): string {
  if (!source) return "";
  const row = source.row ?? Number(source.id.slice(source.id.lastIndexOf("-") + 1));
  const where = source.ref ? `Ref. ${source.ref}` : row ? `Fila ${row}` : "";
  return where && pages.length > 1 ? `Hoja ${pages.indexOf(source.invoice) + 1} · ${where}` : where;
}
