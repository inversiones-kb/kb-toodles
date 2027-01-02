import { captionAt, captionChunks } from "@/utils/captions";
import { useEffect, useState } from "react";

// ponytail: estimated pace (15 to 17 characters a second in their calls so far). The provider also sends the time of
// each character (onAudioAlignment) if this ever drifts too much.
const PER_SECOND = 16;

/** The answer as subtitles that advance while it is being said; once it stops, the last one stays. */
export default function Caption({ text, speaking }: { text: string; speaking: boolean }) {
  const [said, setSaid] = useState(0);
  useEffect(() => {
    if (!speaking) return;
    const timer = setInterval(() => setSaid((n) => n + PER_SECOND / 5), 200);
    return () => clearInterval(timer);
  }, [speaking]);
  const chunks = captionChunks(text);
  const i = !speaking && said ? chunks.length - 1 : captionAt(chunks, said);
  return (
    <span key={i} className="block [animation:fadeIn_0.25s_ease-out]">
      {chunks[i]}
    </span>
  );
}
