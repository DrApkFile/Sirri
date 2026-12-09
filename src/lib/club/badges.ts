// Tab badges (task 16): open votes this browser hasn't seen on the Activity tab, and chat
// messages from other members it hasn't seen. Pure; the reading is in useBadges.
import type { VoteEvent } from "./activity";
import type { OpenedMessage } from "./chat";

export const voteKey = (e: Pick<VoteEvent, "club" | "index">): string => `${e.club}-${e.index.toString()}`;

/** Votes still waiting on members (Squads Active) that aren't in `seen`. */
export function unseenOpenVotes(events: readonly VoteEvent[], seen: ReadonlySet<string>): string[] {
  return events.filter((e) => e.status === "Active" && e.index > 0n && !seen.has(voteKey(e))).map(voteKey);
}

/** Messages after `lastSeenId` written by someone else (a name change isn't a message). */
export function unreadMessages(messages: readonly Pick<OpenedMessage, "id" | "sender" | "kind">[], lastSeenId: number, me: string | undefined): number {
  return messages.filter((m) => m.kind !== "name" && m.id > lastSeenId && m.sender !== me).length;
}

/** "9+" past nine, nothing at zero. */
export const badgeText = (n: number): string | undefined => (n <= 0 ? undefined : n > 9 ? "9+" : String(n));
