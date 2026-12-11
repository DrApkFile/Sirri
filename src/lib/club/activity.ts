// The Activity tab's feed of the clubs this browser is in: each club's newest votes, as Squads
// records them on chain (status and the time of the last change). Pure: the reading is in
// activityRead.ts. What a vote was for, and any amount, stays out.
import { ago } from "@/lib/community/listing";

export interface VoteEvent {
  readonly club: string;
  readonly clubName: string;
  readonly index: bigint;
  /** Squads status kind (Draft, Active, Approved, Executing, Executed, Rejected, Cancelled). */
  readonly status: string;
  /** Unix seconds of the status change; null when Squads keeps none (Executing). */
  readonly atSec: number | null;
  /** Who created the vote, when its transaction account could be read. */
  readonly creator?: string | undefined;
}

export interface FeedItem {
  readonly key: string;
  readonly club: string;
  readonly clubName: string;
  readonly text: string;
  readonly when: string;
  /** True for a vote still waiting on members. */
  readonly open: boolean;
}

const WORDS: Readonly<Record<string, string>> = {
  Draft: "is being set up",
  Active: "is open for votes",
  Approved: "was approved",
  Executing: "is being completed",
  Executed: "was completed",
  Rejected: "was turned down",
  Cancelled: "was cancelled",
};

/** Newest first; events with no time go last. Unknown statuses are left out rather than guessed. */
export function clubFeed(events: readonly VoteEvent[], nowSec: number, limit = 30, nameOf: (club: string, address: string) => string = (_c, a) => a): FeedItem[] {
  return events
    .filter((e) => WORDS[e.status] !== undefined && e.index > 0n)
    .sort((a, b) => (b.atSec ?? -1) - (a.atSec ?? -1))
    .slice(0, limit)
    .map((e) => ({
      key: `${e.club}-${e.index}`,
      club: e.club,
      // A club saved without a name still gets a label, so no row starts blank.
      clubName: e.clubName.trim() === "" ? `Club ${e.club.slice(0, 4)}…${e.club.slice(-4)}` : e.clubName,
      text: `Vote #${e.index.toString()}${e.creator === undefined ? "" : ` by ${nameOf(e.club, e.creator)}`} ${WORDS[e.status]}`,
      when: ago(e.atSec, nowSec),
      open: e.status === "Active" || e.status === "Draft",
    }));
}
