import { authFetch } from "@/lib/auth-fetch";
import { linkIndex, type LinkIndex } from "@/utils/link-index";
import { useEffect, useState } from "react";

let cached: { at: number; index: Promise<LinkIndex> } | null = null;
function load() {
  if (!cached || Date.now() - cached.at > 60_000) {
    const index = authFetch("/api/product-links?only=links")
      .then((res) => res.json())
      .then((body) => {
        if (!body?.success) throw new Error(body?.message);
        return linkIndex(body.links);
      });
    cached = { at: Date.now(), index };
    index.catch(() => (cached = null));
  }
  return cached.index;
}

// The screens showing links now.
const listening = new Set<() => void>();
/** After saving a link: every screen reads them again. */
export const forgetLinks = () => {
  cached = null;
  listening.forEach((read) => read());
};

/** The confirmed links; null while loading. If they can't be read, an empty list: names are used as before. */
export default function useProductLinks() {
  const [links, setLinks] = useState<LinkIndex | null>(null);
  useEffect(() => {
    const read = () => void load().then(setLinks, () => setLinks(new Map()));
    read();
    listening.add(read);
    return () => void listening.delete(read);
  }, []);
  return links;
}
