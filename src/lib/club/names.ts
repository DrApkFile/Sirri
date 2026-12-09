// Members' display names (chat room). A name is a sealed chat message of its own kind (chat.ts),
// so only members can read it and nobody can set another member's name: the sender is bound into
// the encryption. The newest name per sender wins; without one, the shortened address shows.
// What this browser has opened is cached in localStorage per club (next to the club key, which is
// already there), so the Members, Votes and Activity tabs can show names without opening the chat.
import { z } from "zod";
import { checkDisplayName, type OpenedMessage } from "./chat";

export type Names = ReadonlyMap<string, string>;

/** True when `name` is exactly what checkDisplayName would keep. */
export function isCleanName(name: string): boolean {
  const c = checkDisplayName(name);
  return c.ok && c.text === name;
}

export const shortAddr = (a: string): string => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** The name to show for `address`: its display name, else the shortened address. */
export const displayName = (names: Names, address: string): string => names.get(address) ?? shortAddr(address);

/** `names` updated with every name message in `opened` (in id order: the newest wins). */
export function namesFrom(opened: readonly OpenedMessage[], names: Names = new Map()): Map<string, string> {
  const out = new Map(names);
  for (const m of [...opened].sort((a, b) => a.id - b.id)) {
    if (m.kind !== "name") continue;
    out.set(m.sender, m.name);
  }
  return out;
}

const Cached = z.record(z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/), z.string());
const cacheKey = (multisig: string) => `sirri:names:${multisig}`;

/** Names this browser opened for the club. Anything malformed is dropped (the address shows instead). */
export function loadNames(multisig: string): Map<string, string> {
  try {
    const parsed = Cached.safeParse(JSON.parse(localStorage.getItem(cacheKey(multisig)) ?? "{}"));
    if (!parsed.success) return new Map();
    return new Map(Object.entries(parsed.data).filter(([, n]) => isCleanName(n)));
  } catch {
    return new Map(); // no storage or unreadable: addresses show instead
  }
}

export function saveNames(multisig: string, names: Names): void {
  try {
    localStorage.setItem(cacheKey(multisig), JSON.stringify(Object.fromEntries(names)));
  } catch {
    // storage full or blocked: names still show for this visit, from memory
  }
}

export const sameNames = (a: Names, b: Names): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
