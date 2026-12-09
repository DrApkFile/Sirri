"use client";
// The Votes tab's finished votes (completed, paid, cancelled, turned down), from the same club
// events the chat shows, so a chat line's link always lands on its vote.
import type { ClubEvent, VoteRecord } from "@/lib/club/clubEvents";
import { useWallet } from "@solana/wallet-adapter-react";
import { useNameOf } from "./NamesContext";

const FINISHED = new Set(["Executed", "Cancelled", "Rejected"]);
const when = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function PastVotes({ events, votes }: { events: readonly ClubEvent[]; votes: readonly VoteRecord[] }) {
  const { publicKey } = useWallet();
  const nameOf = useNameOf(publicKey?.toBase58());
  const finished = votes.filter((v) => FINISHED.has(v.status)).sort((a, b) => (a.index < b.index ? 1 : -1));
  const rows = finished.flatMap((v) => {
    const mine = events.filter((e) => e.vote === v.index);
    const start = mine.find((e) => !e.key.includes("-end:"));
    const end = mine.find((e) => e.key.includes("-end:"));
    return start === undefined || end === undefined ? [] : [{ index: v.index, start, end }];
  });
  if (rows.length === 0) return null;
  return (
    <section className="card">
      <h2>Past votes</h2>
      <ul className="feed">
        {rows.map(({ index, start, end }) => (
          <li key={index.toString()} id={`vote-${index.toString()}`} className="feed-item past-vote">
            <span className="feed-text">
              <strong>{end.text}</strong> · #{index.toString()}: {start.actor === undefined ? start.text : `${nameOf(start.actor)} ${start.text}`}
            </span>
            <span className="muted feed-when">{when(end.atSec)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
