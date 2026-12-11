import { BUSINESS_BRANCHES, type BusinessBranch } from "../types/businessBranch.types";

/**
 * The confirmed product links (`product_links`), by "branch:code". A product in here was decided by the
 * administrator and is never paired by name; the rest still are, so a partial list works.
 */
export type LinkIndex = Map<string, Partial<Record<BusinessBranch, string | null>>>;

export const linkIndex = (links: { codes: Record<string, string | null> }[]): LinkIndex =>
  new Map(links.flatMap((l) => Object.entries(l.codes).flatMap(([branch, code]) => (code ? [[`${branch}:${code}`, l.codes] as const] : []))));

export const isDecided = (links: LinkIndex, branch: BusinessBranch, code: string) => links.has(`${branch}:${code}`);

/** The code in `to` of a product of `from`; null = confirmed not sold there; undefined = nobody decided yet. */
export const linkedTo = (links: LinkIndex, from: BusinessBranch, code: string, to: BusinessBranch) => links.get(`${from}:${code}`)?.[to];

/** What a search found in each store, plus the linked twin of each, even if its name did not match. */
export function withTwins<T extends { code: string }>(
  links: LinkIndex,
  found: Partial<Record<BusinessBranch, T[]>>,
  catalogs: Partial<Record<BusinessBranch, T[]>>,
): Partial<Record<BusinessBranch, T[]>> {
  const out: Partial<Record<BusinessBranch, T[]>> = {};
  for (const to of BUSINESS_BRANCHES) {
    if (!found[to]) continue;
    const have = new Set(found[to]!.map((p) => p.code));
    const wanted = new Set(
      BUSINESS_BRANCHES.filter((from) => from !== to).flatMap((from) => (found[from] ?? []).flatMap((p) => linkedTo(links, from, p.code, to) || [])),
    );
    out[to] = [...found[to]!, ...(catalogs[to] ?? []).filter((p) => wanted.has(p.code) && !have.has(p.code))];
  }
  return out;
}
