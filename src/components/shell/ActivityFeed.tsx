"use client";
// The Activity tab: votes in your clubs (public Squads records, read here every 15 s while the
// tab is visible) and when listed clubs last did something (/api/community). Never amounts or
// what was bought.
import Link from "next/link";
import { useEffect, useState } from "react";
import { clubFeed, type FeedItem, type VoteEvent } from "@/lib/club/activity";
import { readClubVotes } from "@/lib/club/activityRead";
import { unseenOpenVotes } from "@/lib/club/badges";
import { markVotesSeen } from "@/components/shell/useBadges";
import { apiFetch } from "@/lib/club/apiFetch";
import { loadClubs } from "@/lib/club/store";
import { displayName, loadNames, type Names } from "@/lib/club/names";
import type { ActivityItem, ClubRow } from "@/lib/community/listing";
import { loadFollows, type Follow } from "@/lib/community/follows";
import { browserConnection } from "@/lib/solana/browser";

const POLL_MS = 15_000;

type Loaded<T> = T | "loading" | "failed";

export function ActivityFeed() {
  const [mine, setMine] = useState<Loaded<{ items: FeedItem[]; unreadable: number; clubs: number }>>("loading");
  const [listed, setListed] = useState<Loaded<ActivityItem[]>>("loading");
  const [followed, setFollowed] = useState<Loaded<{ follows: Follow[]; rows: Map<string, ClubRow> }>>("loading");

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    async function tick() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const clubs = loadClubs();
        const connection = browserConnection(window.location.origin);
        const reads = await Promise.all(clubs.map((c) => readClubVotes(connection, c)));
        const events: VoteEvent[] = reads.flatMap((r) => r ?? []);
        const names = new Map<string, Names>(clubs.map((c) => [c.multisig, loadNames(c.multisig)]));
        const namesByClub = (club: string): Names => names.get(club) ?? new Map();
        if (!cancelled) markVotesSeen(unseenOpenVotes(events, new Set()));
        if (!cancelled) setMine({ items: clubFeed(events, Math.floor(Date.now() / 1000), 30, (club, address) => displayName(namesByClub(club), address)), unreadable: reads.filter((r) => r === undefined).length, clubs: clubs.length });
        const res = await apiFetch("/api/community", { method: "GET" }, []);
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { activity?: ActivityItem[]; clubs?: ClubRow[]; examples?: ClubRow[] };
        if (!cancelled) setListed(Array.isArray(body.activity) ? body.activity : "failed");
        const rows = new Map<string, ClubRow>([...(body.clubs ?? []), ...(body.examples ?? [])].map((r) => [r.multisig, r]));
        if (!cancelled) setFollowed({ follows: loadFollows(), rows });
      } catch (e) {
        // Keep what's on screen; a first failure shows "—". Logged for the console only.
        console.warn("activity read failed", e);
        if (!cancelled) setListed((prev) => (prev === "loading" ? "failed" : prev));
        if (!cancelled) setFollowed((prev) => (prev === "loading" ? "failed" : prev));
      } finally {
        busy = false;
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <>
      <div className="page-head">
        <h1>Activity</h1>
        <span className="live-dot">Live</span>
      </div>

      <section className="card">
        <h2>Your clubs</h2>
        {mine === "loading" ? <p className="muted">Reading your clubs&apos; votes…</p> : null}
        {mine !== "loading" && mine !== "failed" && mine.clubs === 0 ? (
          <p className="muted">
            You&apos;re not in a club in this browser yet. <Link href="/clubs/new">Start one</Link> or open an invite link.
          </p>
        ) : null}
        {mine !== "loading" && mine !== "failed" && mine.clubs > 0 && mine.items.length === 0 ? <p className="muted">No votes yet.</p> : null}
        {mine !== "loading" && mine !== "failed" && mine.items.length > 0 ? (
          <ul className="feed">
            {mine.items.map((f) => (
              <li key={f.key} className="feed-item">
                <span className={f.open ? "feed-dot open" : "feed-dot"} aria-hidden="true" />
                <span className="feed-text">
                  <Link href={`/club/${f.club}`}>{f.clubName}</Link> · {f.text}
                </span>
                <span className="muted feed-when">{f.when}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {mine !== "loading" && mine !== "failed" && mine.unreadable > 0 ? <p className="muted">{mine.unreadable} club(s) couldn&apos;t be read right now: —</p> : null}
      </section>

      <section className="card">
        <h2>Clubs you follow</h2>
        {followed === "loading" ? <p className="muted">Loading…</p> : null}
        {followed === "failed" ? <p className="muted">—</p> : null}
        {typeof followed === "object" && followed.follows.length === 0 ? (
          <p className="muted">
            You don&apos;t follow any clubs yet. Follow one on <Link href="/community">Community</Link>; only this browser knows.
          </p>
        ) : null}
        {typeof followed === "object" && followed.follows.length > 0 ? (
          <ul className="feed">
            {followed.follows.map((f) => {
              const r = followed.rows.get(f.multisig);
              return (
                <li key={f.multisig} className="feed-item">
                  <span className="feed-dot" aria-hidden="true" />
                  <span className="feed-text">
                    {r?.name ?? f.name}
                    {r === undefined ? null : (
                      <span className="muted">
                        {" "}
                        · {r.members} members · {r.votes} votes{r.badges.length > 0 ? ` · ${r.badges.map((b) => b.label).join(", ")}` : ""}
                      </span>
                    )}
                  </span>
                  <span className="muted feed-when">{r === undefined ? "No longer listed" : r.lastActive}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>

      <section className="card">
        <h2>Listed clubs</h2>
        <p className="muted">When each listed club last did something on Solana. What it did, and with how much, stays private.</p>
        {listed === "loading" ? <p className="muted">Loading…</p> : null}
        {listed === "failed" ? <p className="muted">—</p> : null}
        {Array.isArray(listed) && listed.length === 0 ? <p className="muted">Nothing yet.</p> : null}
        {Array.isArray(listed) && listed.length > 0 ? (
          <ul className="feed">
            {listed.map((a) => (
              <li key={a.multisig} className="feed-item">
                <span className="feed-dot" aria-hidden="true" />
                <span className="feed-text">
                  {a.name}
                  {a.example ? <span className="muted"> · example</span> : null}
                </span>
                <span className="muted feed-when">{a.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
