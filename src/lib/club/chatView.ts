// The chat room's layout, pure: messages, messages still being sent, club events and name
// changes in time order, with day separators ("Today", "Yesterday", a date), consecutive
// messages from one member grouped, and an unread divider before the first unseen message.
import type { FileRef } from "./chatFile";
import type { OpenedMessage, TokenCardData } from "./chat";
import type { ClubEvent } from "./clubEvents";

/** A message this browser is sending or failed to send (optimistic, not yet on the server). */
export interface PendingMessage {
  readonly localId: string;
  readonly text: string;
  readonly card?: TokenCardData;
  readonly file?: FileRef;
  readonly atSec: number;
  readonly state: "sending" | "failed";
}

export type RoomItem =
  | { readonly kind: "day"; readonly key: string; readonly label: string }
  | { readonly kind: "unread"; readonly key: string }
  | { readonly kind: "event"; readonly key: string; readonly event: ClubEvent }
  | { readonly kind: "name"; readonly key: string; readonly sender: string; readonly name: string; readonly atSec: number }
  | {
      readonly kind: "msg";
      readonly key: string;
      readonly sender: string;
      readonly mine: boolean;
      readonly atSec: number;
      /** Undefined when the message can't be opened. */
      readonly text: string | undefined;
      /** A token card shared from Research. */
      readonly card: TokenCardData | undefined;
      /** A picture or PDF sealed with the chat key. */
      readonly file: FileRef | undefined;
      readonly state: "sent" | "sending" | "failed";
      readonly localId: string | undefined;
      /** First of a run from one member: shows the avatar and name. */
      readonly first: boolean;
      /** Last of a run: the bubble's tail and the space after it. */
      readonly last: boolean;
    };

/** Messages from one member less than this far apart are grouped. */
export const GROUP_GAP_SEC = 5 * 60;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", or a short date (with the year only when it isn't this year), in local time. */
export function dayLabel(atSec: number, now: Date, locale?: string): string {
  const d = new Date(atSec * 1000);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

const dayKey = (atSec: number) => {
  const d = new Date(atSec * 1000);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

type Entry =
  | { at: number; order: number; item: Omit<Extract<RoomItem, { kind: "msg" }>, "first" | "last">; unreadable: boolean; id: number | undefined }
  | { at: number; order: number; item: Exclude<RoomItem, { kind: "msg" | "day" | "unread" }>; id: undefined };

export interface RoomInput {
  readonly messages: readonly OpenedMessage[];
  readonly pending: readonly PendingMessage[];
  readonly events: readonly ClubEvent[];
  readonly me: string | undefined;
  /** The divider goes before the first message from someone else with a larger id; undefined: no divider. */
  readonly unreadAfterId: number | undefined;
  readonly now: Date;
}

/**
 * The room, oldest first. Server messages keep the server's order (by id); events sit where
 * their time falls; messages still being sent come last.
 */
export function buildRoom(input: RoomInput): RoomItem[] {
  const entries: Entry[] = [];
  const msgs = [...input.messages].sort((a, b) => a.id - b.id);
  msgs.forEach((m, i) => {
    if (m.kind === "name") {
      entries.push({ at: m.atSec, order: i, id: undefined, item: { kind: "name", key: `m${m.id}`, sender: m.sender, name: m.name, atSec: m.atSec } });
      return;
    }
    entries.push({
      at: m.atSec,
      order: i,
      id: m.id,
      unreadable: m.kind === "unreadable",
      item: { kind: "msg", key: `m${m.id}`, sender: m.sender, mine: m.sender === input.me, atSec: m.atSec, text: m.kind === "text" ? m.text : undefined, card: m.kind === "text" ? m.card : undefined, file: m.kind === "text" ? m.file : undefined, state: "sent", localId: undefined },
    });
  });
  // Events merge into the message order by time (a message keeps its place; an event goes before the first later message).
  const merged: Entry[] = [];
  const events = [...input.events].sort((a, b) => a.atSec - b.atSec);
  let e = 0;
  for (const m of entries) {
    while (e < events.length && events[e]!.atSec < m.at) {
      const ev = events[e++]!;
      merged.push({ at: ev.atSec, order: -1, id: undefined, item: { kind: "event", key: `e:${ev.key}`, event: ev } });
    }
    merged.push(m);
  }
  for (; e < events.length; e++) merged.push({ at: events[e]!.atSec, order: -1, id: undefined, item: { kind: "event", key: `e:${events[e]!.key}`, event: events[e]! } });
  for (const p of input.pending) {
    merged.push({ at: p.atSec, order: Number.MAX_SAFE_INTEGER, id: undefined, unreadable: false, item: { kind: "msg", key: `p${p.localId}`, sender: input.me ?? "", mine: true, atSec: p.atSec, text: p.text, card: p.card, file: p.file, state: p.state, localId: p.localId } });
  }

  const out: RoomItem[] = [];
  let lastDay: string | undefined;
  let dividerPlaced = input.unreadAfterId === undefined;
  for (const x of merged) {
    const day = dayKey(x.at);
    if (day !== lastDay) {
      out.push({ kind: "day", key: `d${day}`, label: dayLabel(x.at, input.now) });
      lastDay = day;
    }
    if (!dividerPlaced && x.item.kind === "msg" && x.id !== undefined && !x.item.mine && x.id > (input.unreadAfterId ?? 0)) {
      out.push({ kind: "unread", key: "unread" });
      dividerPlaced = true;
    }
    if (x.item.kind === "msg") out.push({ ...x.item, first: true, last: true });
    else out.push(x.item);
  }
  // Group runs: same sender, nothing between, close in time.
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1]!;
    const b = out[i]!;
    if (a.kind === "msg" && b.kind === "msg" && a.sender === b.sender && b.atSec - a.atSec < GROUP_GAP_SEC) {
      out[i - 1] = { ...a, last: false };
      out[i] = { ...b, first: false };
    }
  }
  return out;
}

/** Avatar colours, far apart and dark enough for white text. */
export const AVATAR_COLORS = ["#2f6fdf", "#d9480f", "#2b8a3e", "#ae3ec9", "#c2255c", "#0c8599", "#5f3dc4", "#8a6d00"] as const;

/** A steady colour per member, from their address (FNV-1a hash into the palette). */
export function avatarColor(address: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < address.length; i++) {
    h ^= address.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return AVATAR_COLORS[h % AVATAR_COLORS.length] ?? AVATAR_COLORS[0];
}

/** The avatar's letter: the name's first letter or digit, else the address's first character. */
export function avatarInitial(name: string, address: string): string {
  const m = /[\p{L}\p{N}]/u.exec(name);
  return (m?.[0] ?? address.slice(0, 1)).toLocaleUpperCase();
}
