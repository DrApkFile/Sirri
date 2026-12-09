"use client";
// The club's events (chat room lines, past votes), re-read whenever the club's records or
// votes change. A failed read keeps the last events on screen.
import { useEffect, useState } from "react";
import { isRedemption, type AnyEntry } from "@/core/shares";
import { buildClubEvents, type ClubEvent, type VoteRecord } from "@/lib/club/clubEvents";
import { readBuyTerms, readVoteRecords } from "@/lib/club/clubEventsRead";
import { browserConnection } from "@/lib/solana/browser";

export interface ClubEvents {
  readonly events: readonly ClubEvent[];
  readonly votes: readonly VoteRecord[];
}

export function useClubEvents(multisig: string, seed: Uint8Array, entries: readonly AnyEntry[] | undefined, pulseTick: number): ClubEvents {
  const [state, setState] = useState<ClubEvents>({ events: [], votes: [] });
  useEffect(() => {
    if (entries === undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const votes = await readVoteRecords(browserConnection(window.location.origin), multisig);
        const cashOuts = new Set(entries.filter(isRedemption).map((e) => e.transactionIndex.toString()));
        const buys = await readBuyTerms(multisig, votes, cashOuts, seed);
        if (!cancelled) setState({ events: buildClubEvents(entries, votes, buys), votes });
      } catch (e) {
        console.warn("club events read failed", e); // keep the last events; the next change re-reads
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [multisig, seed, entries, pulseTick]);
  return state;
}
