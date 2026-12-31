/** The page to return to after signing in: only a path of this app, never another site. */
export const safeNext = (next: string | null | undefined) => (next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : null);
