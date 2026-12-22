import { notFound } from "next/navigation";
import { LectorPreview } from "./LectorPreview";

// Development only: the fingerprint pad against the pretend reader (scripts/mock-reader.ts), with made-up people and no server calls.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LectorPreview />;
}
