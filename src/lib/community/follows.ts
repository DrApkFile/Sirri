// Following a listed club: kept only in this browser, so nobody, Sirri's server included, learns
// who follows which club. A followed club's public facts come from /api/community like everyone
// else's; following reads nothing extra.
import { z } from "zod";

const KEY = "sirri.follows.v1";
export const MAX_FOLLOWS = 50;

const Follow = z.strictObject({ multisig: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/), name: z.string().max(40) });
export type Follow = z.infer<typeof Follow>;

/** Bad or foreign entries are dropped one by one, never the whole list. */
export function parseFollows(text: string | null): Follow[] {
  if (text === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Follow[] = [];
  for (const item of raw) {
    const f = Follow.safeParse(item);
    if (f.success && !seen.has(f.data.multisig) && out.length < MAX_FOLLOWS) {
      seen.add(f.data.multisig);
      out.push(f.data);
    }
  }
  return out;
}

export function toggleFollow(list: readonly Follow[], club: Follow): Follow[] {
  if (list.some((f) => f.multisig === club.multisig)) return list.filter((f) => f.multisig !== club.multisig);
  return [...list, { multisig: club.multisig, name: club.name.slice(0, 40) }].slice(-MAX_FOLLOWS);
}

export function loadFollows(): Follow[] {
  return parseFollows(window.localStorage.getItem(KEY));
}

export function saveFollows(list: readonly Follow[]): void {
  window.localStorage.setItem(KEY, JSON.stringify(list));
}
