/** A long spoken answer cut into subtitles: at the end of a sentence when one is near, else between words. */
export function captionChunks(text: string, max = 90): string[] {
  const chunks: string[] = [];
  let now = "";
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    if (now && now.length + 1 + word.length > max) {
      chunks.push(now);
      now = word;
    } else now = now ? `${now} ${word}` : word;
    // A sentence that already fills half a subtitle closes it.
    if (/[.!?]$/.test(now) && now.length >= max / 2) {
      chunks.push(now);
      now = "";
    }
  }
  return now ? [...chunks, now] : chunks;
}

/** The subtitle being said once this many characters have been. */
export function captionAt(chunks: string[], said: number): number {
  let end = 0;
  const i = chunks.findIndex((c) => (end += c.length + 1) > said);
  return i < 0 ? Math.max(0, chunks.length - 1) : i;
}
