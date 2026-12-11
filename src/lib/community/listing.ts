// The /community page (PRD task 7): clubs that choose to be listed, and what anyone can see of
// them. Pure. A listing is a message signed by a member wallet; the server keeps only the
// multisig, the name and the theme. What the page shows is built here, and it has no field for
// holdings, value or performance: holdings are always "Private".
import { accept, refuse, type Result } from "@/core/errors";

export type ListingAction = "list" | "unlist";

export interface ListingRequest {
  readonly action: ListingAction;
  readonly multisig: string;
  readonly name: string; // "" when unlisting
  readonly theme: string; // "" when unlisting
  readonly member: string;
  readonly issuedAtSec: number;
  readonly signature: Uint8Array;
}

/** A signed listing is good for 10 minutes either side of the server's clock. */
export const LISTING_WINDOW_SEC = 600;
export const NAME_MAX = 40;
const THEME = /^[a-z0-9-]{1,80}$/;

/** The exact text a member's wallet signs. Plain words, so the wallet shows what it agrees to. */
export function listingMessage(r: Omit<ListingRequest, "member" | "signature">): string {
  return r.action === "list"
    ? `Sirri: list my club on the community page.\nOnly its name, theme and public facts are shown, never what it owns.\nClub: ${r.multisig}\nName: ${r.name}\nTheme: ${r.theme}\nAt: ${r.issuedAtSec}`
    : `Sirri: remove my club from the community page.\nClub: ${r.multisig}\nAt: ${r.issuedAtSec}`;
}

export interface ListingChecks {
  readonly nowSec: number;
  /** Ed25519 over the UTF-8 message, by `member`. */
  readonly verify: (member: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean>;
  /** The multisig's members on chain, or undefined if it can't be read (refused: fail closed). */
  readonly members: (multisig: string) => Promise<readonly string[] | undefined>;
}

export async function checkListing(r: ListingRequest, c: ListingChecks): Promise<Result<ListingRequest>> {
  if (r.action === "list") {
    const name = r.name.trim();
    if (name === "" || name.length > NAME_MAX || name !== r.name || /[\u0000-\u001f]/.test(name)) return refuse("LISTING_INVALID", "name must be 1-40 plain characters");
    if (!THEME.test(r.theme)) return refuse("LISTING_INVALID", "theme must be a category id");
  }
  if (Math.abs(c.nowSec - r.issuedAtSec) > LISTING_WINDOW_SEC) return refuse("LISTING_STALE", "the signed message is older than 10 minutes");
  const message = new TextEncoder().encode(listingMessage(r));
  if (!(await c.verify(r.member, message, r.signature))) return refuse("LISTING_UNSIGNED", "the signature is not this wallet's over this message");
  const members = await c.members(r.multisig);
  if (members === undefined) return refuse("LISTING_UNREADABLE", "couldn't read the club's members on chain");
  if (!members.includes(r.member)) return refuse("LISTING_NOT_MEMBER", "the signing wallet is not a member of this club");
  return accept(r);
}

// ---- what the page shows ----

export interface Listed {
  readonly multisig: string;
  readonly name: string;
  readonly theme: string;
  readonly listedAtSec: number;
}

/** Public chain facts about a listed club; each is null when it couldn't be read. */
export interface ChainFacts {
  readonly members: number | null;
  readonly votes: number | null; // proposals so far (Squads transaction index)
  readonly createdAtSec: number | null;
  readonly lastActiveSec: number | null;
  /** Days (UTC) in the last 7 with at least one transaction on the multisig. */
  readonly activeDays7: number | null;
  /** Buys the dealer priced for this club whose vote was carried out on chain. */
  readonly buysCompleted: number | null;
  /** Created by Sirri's operator wallet, read from the multisig's creation transaction (src/lib/demo/operator.ts); null if unread. */
  readonly example: boolean | null;
}

export interface ClubRow {
  readonly multisig: string;
  readonly name: string;
  readonly theme: string;
  readonly members: string;
  readonly age: string;
  readonly votes: string;
  readonly holdings: "Private";
}

/** One line per listed club: when it last did something on Solana (what it did stays private). */
export interface ActivityItem {
  readonly multisig: string;
  readonly name: string;
  /** "Last active 3 h ago". */
  readonly text: string;
  /** Created by Sirri's operator (read from chain). */
  readonly example: boolean;
}

const DASH = "—";

export function ago(thenSec: number | null, nowSec: number): string {
  if (thenSec === null || thenSec > nowSec + 60) return DASH;
  const s = Math.max(0, nowSec - thenSec);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86_400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function age(createdAtSec: number | null, nowSec: number): string {
  if (createdAtSec === null || createdAtSec > nowSec + 60) return DASH;
  const days = Math.floor(Math.max(0, nowSec - createdAtSec) / 86_400);
  return days === 0 ? "new today" : days === 1 ? "1 day" : `${days} days`;
}

const count = (n: number | null) => (n === null ? DASH : n.toLocaleString("en-US"));

function rowOf(l: Listed, f: ChainFacts | undefined, nowSec: number): ClubRow {
  return {
    multisig: l.multisig,
    name: l.name,
    theme: l.theme,
    members: count(f?.members ?? null),
    age: age(f?.createdAtSec ?? null, nowSec),
    votes: count(f?.votes ?? null),
    holdings: "Private",
  };
}

const newestListedFirst = (a: Listed, b: Listed) => b.listedAtSec - a.listedAtSec;

/** Listed clubs that Sirri's operator didn't create (unread creators stay here: never called an example by guess). */
export function clubRows(listed: readonly Listed[], facts: ReadonlyMap<string, ChainFacts>, nowSec: number): ClubRow[] {
  return listed.filter((l) => facts.get(l.multisig)?.example !== true).sort(newestListedFirst).map((l) => rowOf(l, facts.get(l.multisig), nowSec));
}

/** Example clubs: listed clubs the chain says Sirri's operator created. */
export function exampleRows(listed: readonly Listed[], facts: ReadonlyMap<string, ChainFacts>, nowSec: number): ClubRow[] {
  return listed.filter((l) => facts.get(l.multisig)?.example === true).sort(newestListedFirst).map((l) => rowOf(l, facts.get(l.multisig), nowSec));
}

const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Latest activity across listed clubs: one line per club with when it last did something on
 * Solana, newest first. The chain shows a time, not what happened, so the line says only that.
 * A club with no readable time is left out; a name is never blank.
 */
export function activityFeed(listed: readonly Listed[], facts: ReadonlyMap<string, ChainFacts>, nowSec: number, limit = 12): ActivityItem[] {
  const seen = new Set<string>();
  const items: { l: Listed; at: number }[] = [];
  for (const l of listed) {
    if (seen.has(l.multisig)) continue;
    seen.add(l.multisig);
    const at = facts.get(l.multisig)?.lastActiveSec ?? null;
    if (at !== null) items.push({ l, at });
  }
  return items
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ l, at }) => {
      const when = ago(at, nowSec);
      const name = l.name.trim();
      return {
        multisig: l.multisig,
        name: name === "" ? `Club ${shortAddress(l.multisig)}` : name,
        text: when === "just now" ? "Active just now" : `Last active ${when}`,
        example: facts.get(l.multisig)?.example === true,
      };
    });
}

/** Themes of listed clubs, most clubs first. */
export function clubThemes(listed: readonly Listed[]): { theme: string; clubs: number }[] {
  const n = new Map<string, number>();
  for (const l of listed) n.set(l.theme, (n.get(l.theme) ?? 0) + 1);
  return [...n.entries()].map(([theme, clubs]) => ({ theme, clubs })).sort((a, b) => b.clubs - a.clubs || a.theme.localeCompare(b.theme));
}

// ---- "Most active clubs" (task 15) ----

/** Shown above the board. */
export const ACTIVE_LINE = "Clubs are private, so we rank activity, not returns.";

export interface ActiveRow {
  readonly rank: number;
  readonly multisig: string;
  readonly name: string;
  readonly theme: string;
  readonly members: string;
  readonly buys: string;
  readonly activeDays: string;
  readonly age: string;
}

/** Distinct UTC days in the 7 days up to `nowSec` that have at least one of `times`. */
export function activeDaysIn7(times: readonly number[], nowSec: number): number {
  const since = nowSec - 7 * 86_400;
  return new Set(times.filter((t) => t > since && t <= nowSec + 60).map((t) => Math.floor(t / 86_400))).size;
}

/** Higher first; unknown (null) after every known value. */
const desc = (a: number | null, b: number | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a);

/**
 * Listed clubs ranked by members, then buys completed, then active days in the last 7, then
 * age (older first). Only public facts and Sirri's own count of completed buys: there is no
 * field for value, holdings or returns. Only clubs the chain says Sirri's operator did NOT
 * create: example clubs never rank, and a club whose creator can't be read waits until it can.
 */
export function activeRanking(listed: readonly Listed[], facts: ReadonlyMap<string, ChainFacts>, nowSec: number, limit = 10): ActiveRow[] {
  const f = (m: string) => facts.get(m);
  const ageSec = (m: string) => {
    const c = f(m)?.createdAtSec ?? null;
    return c === null ? null : nowSec - c;
  };
  return listed
    .filter((l) => f(l.multisig)?.example === false)
    .sort(
      (a, b) =>
        desc(f(a.multisig)?.members ?? null, f(b.multisig)?.members ?? null) ||
        desc(f(a.multisig)?.buysCompleted ?? null, f(b.multisig)?.buysCompleted ?? null) ||
        desc(f(a.multisig)?.activeDays7 ?? null, f(b.multisig)?.activeDays7 ?? null) ||
        desc(ageSec(a.multisig), ageSec(b.multisig)) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit)
    .map((l, i) => {
      const x = f(l.multisig);
      const days = x?.activeDays7 ?? null;
      return {
        rank: i + 1,
        multisig: l.multisig,
        name: l.name,
        theme: l.theme,
        members: count(x?.members ?? null),
        buys: count(x?.buysCompleted ?? null),
        activeDays: days === null ? DASH : `${days} of 7`,
        age: age(x?.createdAtSec ?? null, nowSec),
      };
    });
}

// ---- live counts, honestly (task 16) ----

/** A buy the dealer priced for a club: which vote, and when its price was attached. */
export interface PricedBuy {
  readonly multisig: string;
  readonly transactionIndex: bigint;
  readonly boundAtSec: number;
}

/**
 * Counts over the clubs Sirri's server can see publicly: listed clubs and clubs its trading
 * partner priced a buy for. A club that never listed or bought is invisible to the server and
 * isn't counted (the page says so). Example clubs (created by Sirri's operator, read from chain)
 * are never counted. Each count is null ("—") if any club it needs can't be read, its creator
 * included.
 */
export interface LiveCounts {
  /** Known clubs whose multisig was created in the last 7 days. */
  readonly clubsThisWeek: number | null;
  /** Priced buys carried out on chain whose price was attached since 00:00 UTC today. */
  readonly privateBuysToday: number | null;
  /** Members across the known clubs. */
  readonly membersJoined: number | null;
  /** How many clubs the counts cover (example clubs left out). */
  readonly clubsSeen: number;
}

export function knownClubs(listed: readonly Listed[], priced: readonly PricedBuy[]): string[] {
  return [...new Set([...listed.map((l) => l.multisig), ...priced.map((p) => p.multisig)])].sort();
}

export function liveCounts(
  known: readonly string[],
  priced: readonly PricedBuy[],
  facts: ReadonlyMap<string, ChainFacts>,
  executed: ReadonlyMap<string, ReadonlySet<bigint> | null>,
  nowSec: number,
): LiveCounts {
  const weekAgo = nowSec - 7 * 86_400;
  const midnight = Math.floor(nowSec / 86_400) * 86_400;
  let clubsThisWeek: number | null = 0;
  let membersJoined: number | null = 0;
  let clubsSeen = 0;
  for (const m of known) {
    const f = facts.get(m);
    if (f === undefined || f.members === null || f.example === null) {
      clubsThisWeek = null;
      membersJoined = null;
      clubsSeen = 0;
      break;
    }
    if (f.example) continue;
    clubsSeen += 1;
    membersJoined += f.members;
    // A readable club without a creation time has over 1,000 transactions of history: not new.
    if (clubsThisWeek !== null && f.createdAtSec !== null && f.createdAtSec > weekAgo) clubsThisWeek += 1;
  }
  let privateBuysToday: number | null = 0;
  for (const p of priced.filter((x) => x.boundAtSec >= midnight)) {
    const example = facts.get(p.multisig)?.example;
    const done = executed.get(p.multisig);
    if (example === undefined || example === null || done === undefined || done === null) {
      privateBuysToday = null;
      break;
    }
    if (!example && done.has(p.transactionIndex)) privateBuysToday += 1;
  }
  return { clubsThisWeek, privateBuysToday, membersJoined, clubsSeen: clubsThisWeek === null ? known.length : clubsSeen };
}
