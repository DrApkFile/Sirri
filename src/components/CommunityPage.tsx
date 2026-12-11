"use client";
// /community: what the public can see. First, what a normal token exposes (its biggest
// holders and what they hold, from CoinGecko); then the clubs that chose to be listed, where
// holdings are always "Private". Missing data shows "—".
import Link from "next/link";
import { useEffect, useState } from "react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { apiFetch } from "@/lib/club/apiFetch";
import { holdersPath, parseHolders, type Holder } from "@/lib/coingecko/market";
import { CATEGORIES_PATH, DEFAULT_THEMES, trendingCategories, type Category } from "@/lib/coingecko/themes";
import { EXAMPLE_SUBHEADING } from "@/lib/demo/operator";
import { ACTIVE_LINE, type ActiveRow, type ActivityItem, type ClubRow, type LiveCounts } from "@/lib/community/listing";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";

interface Listing {
  readonly clubs: ClubRow[];
  readonly examples: ClubRow[];
  readonly active: ActiveRow[];
  readonly counts: LiveCounts;
  readonly activity: ActivityItem[];
  readonly themes: { theme: string; clubs: number }[];
}

type Loaded<T> = T | "loading" | "failed";

async function getJson(path: string): Promise<unknown> {
  const res = await apiFetch(path, { method: "GET" }, []);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as unknown;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const themeName = (id: string) => DEFAULT_THEMES.find((t) => t.id === id)?.name ?? id.replace(/-/g, " ");
const money = (text: string | null) => {
  if (text === null) return "—";
  const n = Number(text);
  if (!Number.isFinite(n)) return "—";
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)} million` : `$${Math.round(n).toLocaleString("en-US")}`;
};
const pct = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

const EXAMPLE = TEST_MIRRORS[0];

/** Shown wherever listed clubs would be, while there are none. */
export const NO_CLUBS_LISTED = "No clubs listed yet: list yours from your club's Members tab.";

export function CommunityPage() {
  const [holders, setHolders] = useState<Loaded<Holder[]>>("loading");
  const [listing, setListing] = useState<Loaded<Listing>>("loading");
  const [trending, setTrending] = useState<Loaded<Category[]>>("loading");
  const [readAt, setReadAt] = useState<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    function settle<T>(set: (v: Loaded<T>) => void, work: Promise<T | undefined>) {
      work.then(
        (v) => {
          if (!cancelled) set(v ?? "failed");
        },
        () => {
          if (!cancelled) set("failed");
        },
      );
    }
    if (EXAMPLE !== undefined) settle(setHolders, getJson(`/api/cg${holdersPath(EXAMPLE.pricedBy.mainnetMint)}`).then((j) => parseHolders(j, 8)));
    settle(setTrending, getJson(`/api/cg${CATEGORIES_PATH}`).then((j) => trendingCategories(j, 5, 100_000_000)));
    settle(setListing, getJson("/api/community").then((j) => j as Listing));
    setReadAt(Math.floor(Date.now() / 1000));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="page-head">
        <h1>Community</h1>
        <Link className="btn secondary" href="/exposure">
          Your wallet&apos;s exposure
        </Link>
      </div>
      <p className="lede">On a normal blockchain anyone can see who holds what. Sirri clubs show that they exist, never what they own.</p>
      <LiveCountsStrip counts={typeof listing === "object" ? listing.counts : undefined} />

      {EXAMPLE === undefined ? null : (
        <section className="card">
          <h2>What a normal token shows everyone</h2>
          <p className="muted">The biggest holders of {EXAMPLE.symbol.replace(/^t/, "")} on Solana right now. Anyone can look these up.</p>
          <p className="muted">
            Curious what anyone can see about your own wallet? <Link href="/exposure">Check it with your wallet</Link>.
          </p>
          {holders === "loading" ? <p className="muted">Asking CoinGecko…</p> : null}
          {holders === "failed" ? <p className="muted">Holders: —</p> : null}
          {Array.isArray(holders) ? (
            <table>
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th className="num">Share</th>
                  <th className="num">Worth</th>
                </tr>
              </thead>
              <tbody>
                {holders.map((h) => (
                  <tr key={h.rank}>
                    <td className="mono">{short(h.address)}</td>
                    <td className="num">{Number(h.percentage).toFixed(2)}%</td>
                    <td className="num">{money(h.valueUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <CoinGeckoAttribution {...(readAt === undefined ? {} : { pricedAtSec: readAt })} />
        </section>
      )}

      <section className="card">
        <h2>Most active clubs</h2>
        <p className="muted">{ACTIVE_LINE} Listed clubs only, not the example clubs, ranked by members, then buys completed, then days active in the last week, then age.</p>
        {listing === "loading" ? <p className="muted">Loading…</p> : null}
        {listing === "failed" ? <p className="muted">The ranking isn&apos;t available right now: —</p> : null}
        {typeof listing === "object" && listing.active.length === 0 ? <p className="muted">{NO_CLUBS_LISTED}</p> : null}
        {typeof listing === "object" && listing.active.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Club</th>
                <th className="num">Members</th>
                <th className="num">Buys</th>
                <th className="num">Active</th>
                <th className="num">Age</th>
              </tr>
            </thead>
            <tbody>
              {listing.active.map((c) => (
                <tr key={c.multisig}>
                  <td>
                    {c.rank}. {c.name}
                    <br />
                    <span className="muted">{themeName(c.theme)}</span>
                  </td>
                  <td className="num">{c.members}</td>
                  <td className="num">{c.buys}</td>
                  <td className="num">{c.activeDays}</td>
                  <td className="num">{c.age}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <p className="muted">Buys: votes to buy that the club carried out. Active: days in the last 7 with a club transaction on Solana.</p>
      </section>

      <section className="card">
        <h2>Clubs that chose to be listed</h2>
        {listing === "loading" ? <p className="muted">Loading…</p> : null}
        {listing === "failed" ? <p className="muted">The list isn&apos;t available right now: —</p> : null}
        {typeof listing === "object" && listing.clubs.length === 0 ? <p className="muted">{NO_CLUBS_LISTED}</p> : null}
        {typeof listing === "object" && listing.clubs.length > 0 ? <ClubTable rows={listing.clubs} /> : null}
      </section>

      {typeof listing === "object" && listing.examples.length > 0 ? (
        <section className="card">
          <h2>Example clubs</h2>
          <p className="muted">{EXAMPLE_SUBHEADING}</p>
          <ClubTable rows={listing.examples} />
        </section>
      ) : null}

      {typeof listing === "object" && listing.activity.length > 0 ? (
        <section className="card">
          <h2>Latest activity</h2>
          <p className="muted">When each listed club last did something on Solana. What it did, and with how much, stays private.</p>
          <ul className="feed">
            {listing.activity.map((a) => (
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
        </section>
      ) : null}

      <section className="card">
        <h2>Themes</h2>
        {typeof listing === "object" && listing.themes.length > 0 ? (
          <p>
            Listed clubs invest in:{" "}
            {listing.themes.map((t, i) => (
              <span key={t.theme}>
                {i === 0 ? "" : ", "}
                {themeName(t.theme)} ({t.clubs})
              </span>
            ))}
          </p>
        ) : null}
        <p className="muted">Moving most in the last 24 hours (CoinGecko categories over $100 million):</p>
        {trending === "loading" ? <p className="muted">Loading…</p> : null}
        {trending === "failed" ? <p className="muted">—</p> : null}
        {Array.isArray(trending) ? (
          <table>
            <tbody>
              {trending.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{pct(c.change24hPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <CoinGeckoAttribution />
      </section>
    </>
  );
}

/** Listed clubs, or example clubs: public facts only; holdings are always "Private". */
function ClubTable({ rows }: { rows: readonly ClubRow[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Club</th>
          <th className="num">Members</th>
          <th className="num">Age</th>
          <th className="num">Votes</th>
          <th className="num">Holdings</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.multisig}>
            <td>
              {c.name}
              <br />
              <span className="muted">{themeName(c.theme)}</span>
            </td>
            <td className="num">{c.members}</td>
            <td className="num">{c.age}</td>
            <td className="num">{c.votes}</td>
            <td className="num">{c.holdings}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const shown = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("en-US"));

/** Task 16: real counts from the chain, labelled as test-network figures; "—" when unreadable. */
function LiveCountsStrip({ counts }: { counts: LiveCounts | undefined }) {
  const items = [
    { label: "clubs formed this week", value: shown(counts?.clubsThisWeek) },
    { label: "private buys today", value: shown(counts?.privateBuysToday) },
    { label: "members joined", value: shown(counts?.membersJoined) },
  ];
  return (
    <section className="card counts" aria-label="Live counts on the test network">
      <ul className="counts-row">
        {items.map((i) => (
          <li key={i.label}>
            <span className="counts-value">{i.value}</span>
            <span className="counts-label">{i.label}</span>
          </li>
        ))}
      </ul>
      <p className="muted">
        On the test network, read from Solana just now. Counted over the {counts?.clubsSeen === 1 ? "1 club" : `${shown(counts?.clubsSeen)} clubs`} Sirri can see publicly: those listed here or that bought
        through its trading partner, leaving out the example clubs Sirri runs. Other clubs stay invisible, so they aren&apos;t counted. &ldquo;Today&rdquo; is UTC.
      </p>
    </section>
  );
}
