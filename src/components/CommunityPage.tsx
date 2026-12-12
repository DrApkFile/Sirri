"use client";
// /community: what the public can see, in four tabs (the tab is in the URL, ?tab=…).
// Discover: the clubs that chose to be listed (filters, most active, examples), where holdings are
// always "Private". Themes: the theme board from CoinGecko. Following: the clubs this browser
// follows and their latest public activity. Exposure: what a normal token and your own wallet show
// everyone. Missing data shows "—".
import { useCallback, useEffect, useState } from "react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { apiFetch } from "@/lib/club/apiFetch";
import { holdersPath, parseHolders, type Holder } from "@/lib/coingecko/market";
import { CATEGORIES_PATH, DEFAULT_THEMES, trendingCategories, type Category } from "@/lib/coingecko/themes";
import { EXAMPLE_SUBHEADING } from "@/lib/demo/operator";
import { ACTIVE_LINE, type ActiveRow, type ActivityItem, type ClubRow, type LiveCounts } from "@/lib/community/listing";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";
import { CLUB_CATEGORIES, filterClubs, type CategoryId, type JoinFilter } from "@/lib/community/categories";
import { themeBoard } from "@/lib/coingecko/themeBoard";
import { ClubCards } from "@/components/community/ClubCards";
import { WalletExposure } from "@/components/exposure/WalletExposure";
import { loadFollows, type Follow } from "@/lib/community/follows";
import { COMMUNITY_TABS, communityTabQuery, parseCommunityTab, type CommunityTab } from "@/lib/community/tabs";
import { SYNCED_EVENT } from "@/lib/sync/client";

const TAB_LABEL: Record<CommunityTab, string> = { discover: "Discover", themes: "Themes", following: "Following", exposure: "Exposure" };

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
const themeName = (id: string) => CLUB_CATEGORIES.find((t) => t.id === id)?.name ?? DEFAULT_THEMES.find((t) => t.id === id)?.name ?? id.replace(/-/g, " ");
const money = (text: string | null) => {
  if (text === null) return "—";
  const n = Number(text);
  if (!Number.isFinite(n)) return "—";
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)} million` : `$${Math.round(n).toLocaleString("en-US")}`;
};
const bigMoney = (n: number | null) => (n === null ? "—" : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString("en-US")}`);
const pct = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

const EXAMPLE = TEST_MIRRORS[0];

/** Shown wherever listed clubs would be, while there are none. */
export const NO_CLUBS_LISTED = "No clubs listed yet: list yours from your club's Members tab.";

export function CommunityPage() {
  const [holders, setHolders] = useState<Loaded<Holder[]>>("loading");
  const [listing, setListing] = useState<Loaded<Listing>>("loading");
  const [categories, setCategories] = useState<Loaded<{ json: unknown; trending: Category[] }>>("loading");
  const [readAt, setReadAt] = useState<number | undefined>(undefined);
  const [filter, setFilter] = useState<{ category: CategoryId | "all"; join: JoinFilter }>({ category: "all", join: "all" });
  const [tab, setTab] = useState<CommunityTab>("discover");
  const [follows, setFollows] = useState<Follow[]>([]);

  useEffect(() => {
    const read = () => setTab(parseCommunityTab(new URLSearchParams(window.location.search).get("tab")));
    read();
    window.addEventListener("popstate", read);
    const onSynced = () => setFollows(loadFollows());
    window.addEventListener(SYNCED_EVENT, onSynced);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener(SYNCED_EVENT, onSynced);
    };
  }, []);

  // Following is read again each time its tab opens, so a Follow tapped on Discover shows up.
  useEffect(() => {
    if (tab === "following") setFollows(loadFollows());
  }, [tab]);

  const go = useCallback((next: CommunityTab) => {
    const qs = communityTabQuery(window.location.search, next);
    window.history.pushState(null, "", qs === "" ? window.location.pathname : `${window.location.pathname}?${qs}`);
    setTab(next);
  }, []);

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
    settle(setCategories, getJson(`/api/cg${CATEGORIES_PATH}`).then((j) => { const trending = trendingCategories(j, 5, 100_000_000); return trending === undefined ? undefined : { json: j, trending }; }));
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
      </div>
      <p className="lede">On a normal blockchain anyone can see who holds what. Sirri clubs show that they exist, never what they own.</p>
      <div className="seg-wrap">
        <div className="seg" role="tablist" aria-label="Community">
          {COMMUNITY_TABS.map((t) => (
            <button key={t} type="button" role="tab" id={`ctab-${t}`} aria-controls={`cpanel-${t}`} aria-selected={tab === t} className={tab === t ? "seg-btn active" : "seg-btn"} onClick={() => go(t)}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      <div role="tabpanel" id={`cpanel-${tab}`} aria-labelledby={`ctab-${tab}`}>
      {tab !== "discover" ? null : (
        <>
      <LiveCountsStrip counts={typeof listing === "object" ? listing.counts : undefined} />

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
        {typeof listing === "object" && listing.clubs.length > 0 ? (
          <>
            <p className="muted">Follow a club to see its public activity in your Activity tab. Only this browser knows whom you follow. Open clubs take join requests and vote on each one.</p>
            <div className="club-filters">
              <label>
                Category
                <select value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value as CategoryId | "all" })}>
                  <option value="all">All categories</option>
                  {CLUB_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  <option value="other">Other</option>
                </select>
              </label>
              <label>
                Joining
                <select value={filter.join} onChange={(e) => setFilter({ ...filter, join: e.target.value as JoinFilter })}>
                  <option value="all">Open and invite only</option>
                  <option value="open">Open to join</option>
                  <option value="invite">Invite only</option>
                </select>
              </label>
            </div>
            {filterClubs(listing.clubs, filter).length === 0 ? <p className="muted">No listed club matches these filters.</p> : <ClubCards rows={filterClubs(listing.clubs, filter)} themeName={themeName} />}
          </>
        ) : null}
      </section>

      {typeof listing === "object" && listing.examples.length > 0 ? (
        <section className="card">
          <h2>Example clubs</h2>
          <p className="muted">{EXAMPLE_SUBHEADING}</p>
          <ClubCards rows={listing.examples} themeName={themeName} />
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

        </>
      )}

      {tab !== "following" ? null : <FollowingTab follows={follows} listing={listing} themeName={themeName} />}

      {tab !== "themes" ? null : (
      <section className="card">
        <h2>Theme board</h2>
        <p className="muted">How each club category moved on CoinGecko in the last 24 hours, and how many listed clubs chose it.</p>
        {categories === "loading" ? <p className="muted">Loading…</p> : null}
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th className="num">24 h</th>
              <th className="num">Market cap</th>
              <th className="num">Clubs</th>
            </tr>
          </thead>
          <tbody>
            {themeBoard(typeof categories === "object" ? categories.json : undefined, typeof listing === "object" ? listing.themes : []).map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td className={r.change24hPct === null ? "num" : r.change24hPct < 0 ? "num down" : "num up"}>{pct(r.change24hPct)}</td>
                <td className="num">{bigMoney(r.marketCapUsd)}</td>
                <td className="num">{typeof listing === "object" ? r.clubs : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Moving most overall (CoinGecko categories over $100 million):</p>
        {categories === "failed" ? <p className="muted">—</p> : null}
        {typeof categories === "object" ? (
          <table>
            <tbody>
              {categories.trending.map((c) => (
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
      )}

      {tab !== "exposure" ? null : (
        <>
          <WalletExposure embedded />
          {EXAMPLE === undefined ? null : (
        <section className="card">
          <h2>What a normal token shows everyone</h2>
          <p className="muted">The biggest holders of {EXAMPLE.symbol.replace(/^t/, "")} on Solana right now. Anyone can look these up.</p>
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
        </>
      )}
      </div>
    </>
  );
}

/** Clubs this browser follows: their public card and when each last did something on Solana. */
function FollowingTab({ follows, listing, themeName }: { follows: Follow[]; listing: Loaded<Listing>; themeName: (id: string) => string }) {
  if (follows.length === 0) {
    return (
      <section className="card">
        <h2>Clubs you follow</h2>
        <p className="muted">You don&apos;t follow any club yet. Tap Follow on a club in Discover to see its public activity here. Only you know whom you follow.</p>
      </section>
    );
  }
  const followed = new Set(follows.map((f) => f.multisig));
  const rows = typeof listing === "object" ? [...listing.clubs, ...listing.examples].filter((c) => followed.has(c.multisig)) : [];
  const gone = typeof listing === "object" ? follows.filter((f) => !rows.some((r) => r.multisig === f.multisig)) : [];
  const activity = typeof listing === "object" ? listing.activity.filter((a) => followed.has(a.multisig)) : [];
  return (
    <>
      <section className="card">
        <h2>Latest from clubs you follow</h2>
        <p className="muted">When each club last did something on Solana. What it did, and with how much, stays private.</p>
        {listing === "loading" ? <p className="muted">Loading…</p> : null}
        {listing === "failed" ? <p className="muted">Activity isn&apos;t available right now: —</p> : null}
        {typeof listing === "object" && activity.length === 0 ? <p className="muted">No activity from these clubs yet: —</p> : null}
        {activity.length > 0 ? (
          <ul className="feed">
            {activity.map((a) => (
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
      <section className="card">
        <h2>Clubs you follow</h2>
        <p className="muted">Only you can see this list. It is never public.</p>
        {rows.length > 0 ? <ClubCards rows={rows} themeName={themeName} /> : null}
        {gone.length > 0 ? <p className="muted">No longer listed: {gone.map((g) => g.name || `${g.multisig.slice(0, 4)}…`).join(", ")}.</p> : null}
      </section>
    </>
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
