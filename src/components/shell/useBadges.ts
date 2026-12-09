"use client";
// The numbers on the app's tabs (task 16): Clubs = chat messages from other members not seen
// yet, Activity = open votes not seen on the Activity tab. Read from this browser's clubs every
// 30 s while the page is visible; anything unreadable adds nothing (no badge, never a guess).
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { readClubVotes } from "@/lib/club/activityRead";
import { unreadMessages, unseenOpenVotes } from "@/lib/club/badges";
import { chatKey, openMessage } from "@/lib/club/chat";
import { anySavedSession, lastSeen, readChat } from "@/lib/club/chatClient";
import { loadNames, namesFrom, saveNames, sameNames } from "@/lib/club/names";
import { base64UrlToBytes } from "@/lib/club/snapshot";
import { loadClubs } from "@/lib/club/store";
import { browserConnection } from "@/lib/solana/browser";

const POLL_MS = 30_000;

export interface Badges {
  readonly messages: number;
  readonly votes: number;
}
const BadgeContext = createContext<Badges>({ messages: 0, votes: 0 });
const SEEN_VOTES = "sirri:seen-votes";
const CHANGED = "sirri:badges-changed";

export function seenVotes(): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SEEN_VOTES) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set(); // unreadable: everything open counts as new once
  }
}

/** The Activity tab calls this with the open votes it showed. */
export function markVotesSeen(keys: readonly string[]): void {
  const seen = seenVotes();
  const before = seen.size;
  for (const k of keys) seen.add(k);
  if (seen.size === before) return;
  localStorage.setItem(SEEN_VOTES, JSON.stringify([...seen].slice(-500)));
  window.dispatchEvent(new Event(CHANGED));
}

/** Tell the tabs to re-count now (after reading messages, say). */
export const badgesChanged = (): void => void window.dispatchEvent(new Event(CHANGED));

function usePolledBadges(): Badges {
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58();
  const [counts, setCounts] = useState({ messages: 0, votes: 0 });
  useEffect(() => {
    let cancelled = false;
    let busy = false;
    async function tick() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const clubs = loadClubs();
        const connection = browserConnection(window.location.origin);
        const seen = seenVotes();
        const [votes, messages] = await Promise.all([
          Promise.all(clubs.map(async (c) => unseenOpenVotes((await readClubVotes(connection, c)) ?? [], seen).length)),
          Promise.all(
            clubs.map(async (c) => {
              const token = anySavedSession(c.multisig);
              if (token === undefined) return 0;
              const after = lastSeen(c.multisig);
              const seed = base64UrlToBytes(c.seedB64u);
              const r = await readChat(token, after, seed);
              if (!r.ok) return 0;
              const key = await chatKey(seed);
              const opened = await Promise.all(r.value.messages.map((m) => openMessage(key, c.multisig, m)));
              const names = loadNames(c.multisig);
              const updated = namesFrom(opened, names);
              if (!sameNames(names, updated)) saveNames(c.multisig, updated);
              return unreadMessages(opened, after, me);
            }),
          ),
        ]);
        if (!cancelled) setCounts({ votes: votes.reduce((a, b) => a + b, 0), messages: messages.reduce((a, b) => a + b, 0) });
      } catch (e) {
        console.warn("badge read failed", e); // keep the last counts; the next tick tries again
      } finally {
        busy = false;
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    const now = () => void tick();
    window.addEventListener(CHANGED, now);
    document.addEventListener("visibilitychange", now);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener(CHANGED, now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [me]);
  return counts;
}

/** One poller for both tab bars (top and bottom). */
export function BadgeProvider({ children }: { children: ReactNode }) {
  return createElement(BadgeContext.Provider, { value: usePolledBadges() }, children);
}

export const useBadges = (): Badges => useContext(BadgeContext);
