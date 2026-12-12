"use client";
// The Research tab: what's trending on Solana right now, one token card at a time (swipe or
// scroll up for the next), starting from CoinGecko's trending pools. Each card is scored from
// CoinGecko's GT Score and Sirri's buy bar. "Share to club" posts the card into a club's chat;
// "Propose to club" opens that club's Buy sheet for the token (the normal vote follows).
// The window picker at the top (5m, 1h, 6h, 24h) is saved as a preference that syncs with the
// wallet; /app/research?token=<mint> (a card tapped in a club's chat) shows that token first.
import { useCallback, useEffect, useRef, useState } from "react";
import { loadClubs, type StoredClub } from "@/lib/club/store";
import { cardData, loadWindow, MINT, readFeed, readToken, saveWindow, stashShare, type ResearchCard } from "@/lib/research/client";
import { TRENDING_WINDOWS, type TrendingWindow } from "@/lib/coingecko/trending";
import { SYNCED_EVENT } from "@/lib/sync/client";
import { Sheet } from "@/components/ui/Sheet";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { TokenCard } from "./TokenCard";

type Pick = { kind: "share" | "propose"; card: ResearchCard } | undefined;

const WINDOW_LABEL: Record<TrendingWindow, string> = { "5m": "5 min", "1h": "1 hour", "6h": "6 hours", "24h": "24 hours" };

export function ResearchFeed() {
  const [cards, setCards] = useState<ResearchCard[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [readAt, setReadAt] = useState<number | undefined>(undefined);
  const [clubs, setClubs] = useState<StoredClub[]>([]);
  const [pick, setPick] = useState<Pick>(undefined);
  const busy = useRef(false);
  const feed = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [span, setSpan] = useState<TrendingWindow | undefined>(undefined);
  const [shared, setShared] = useState<{ card: ResearchCard; trending: boolean | null; window: TrendingWindow } | undefined>(undefined);
  const [sharedNote, setSharedNote] = useState<string | undefined>(undefined);
  /** Bumped on every window change, so a page read for the old window is dropped. */
  const gen = useRef(0);

  /** One card up or down (the buttons and arrow keys on a laptop; phones swipe). */
  const step = useCallback((dir: 1 | -1) => {
    const el = feed.current;
    if (el === null) return;
    el.scrollBy({ top: dir * el.clientHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t !== null && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector("[role=dialog]") !== null) return;
      const dir = e.key === "ArrowDown" || e.key === "PageDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "PageUp" || e.key === "k" ? -1 : 0;
      if (dir === 0) return;
      e.preventDefault();
      step(dir);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const more = useCallback(async () => {
    if (busy.current || !hasMore || span === undefined) return;
    busy.current = true;
    setLoading(true);
    const mine = gen.current;
    const next = page + 1;
    const r = await readFeed(next, span);
    if (mine !== gen.current) return; // the window changed while this page loaded
    busy.current = false;
    setLoading(false);
    if (!r.ok) return setError(r.status === 503 ? "CoinGecko isn't set up on this server." : `We couldn't load trending tokens from CoinGecko (${r.detail}).`);
    setError(undefined);
    setPage(next);
    setHasMore(r.page.hasMore);
    setReadAt(r.page.readAtSec);
    setCards((old) => {
      const have = new Set(old.map((c) => c.mint));
      return [...old, ...r.page.cards.filter((c) => !have.has(c.mint))];
    });
  }, [page, hasMore, span]);

  /** Start the feed over on another window. */
  const pickWindow = useCallback((w: TrendingWindow, save: boolean) => {
    if (save) saveWindow(w);
    gen.current++;
    busy.current = false;
    setSpan(w);
    setCards([]);
    setPage(0);
    setHasMore(true);
    setLoading(false);
    setError(undefined);
    feed.current?.scrollTo({ top: 0 });
    setAt(0);
  }, []);

  useEffect(() => {
    setClubs(loadClubs());
    const start = loadWindow();
    pickWindow(start, false);
    const token = new URLSearchParams(window.location.search).get("token");
    if (token !== null && MINT.test(token)) {
      setSharedNote("Loading the shared token from CoinGecko…");
      void readToken(token, start).then((r) => {
        if (r.ok) {
          setShared({ card: r.card, trending: r.trending, window: start });
          setSharedNote(undefined);
        } else setSharedNote(r.status === 503 ? "CoinGecko isn't set up on this server." : `We couldn't load the shared token from CoinGecko (${r.detail}).`);
      });
    }
    return undefined;
  }, [pickWindow]);

  // The pick saved on another device arrives with the first sync in a new browser.
  useEffect(() => {
    function onSynced() {
      const w = loadWindow();
      if (span !== undefined && w !== span) pickWindow(w, false);
    }
    window.addEventListener(SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(SYNCED_EVENT, onSynced);
  }, [span, pickWindow]);

  // Load the first page whenever the window is set or changed.
  useEffect(() => {
    if (span !== undefined && page === 0 && cards.length === 0 && hasMore && !busy.current) void more();
  }, [span, page, cards.length, hasMore, more]);

  const shown = shared === undefined ? cards : [shared.card, ...cards.filter((c) => c.mint !== shared.card.mint)];
  // Still trending in this window? Yes if the feed loaded it; else what the server read for the
  // window it was opened on; on another window, no only once every page has loaded without it.
  const sharedTrends: boolean | null =
    shared === undefined ? null : cards.some((c) => c.mint === shared.card.mint) ? true : span === shared.window ? shared.trending : !hasMore && !loading ? false : null;
  const sharedLabel = shared === undefined ? undefined : sharedTrends === false ? "Shared in chat · No longer trending" : "Shared in chat";

  const onNear = useCallback(
    (i: number) => {
      if (i >= shown.length - 3) void more();
    },
    [shown.length, more],
  );

  function choose(club: StoredClub) {
    if (pick === undefined) return;
    const target = pick.kind === "share" ? `/club/${club.multisig}?tab=chat&share=${pick.card.mint}` : `/club/${club.multisig}?buy=${pick.card.mint}`;
    if (pick.kind === "share") stashShare(cardData(pick.card, readAt ?? Math.floor(Date.now() / 1000)));
    window.location.assign(target);
  }

  return (
    <section className="research" aria-label="Research">
      <header className="research-head">
        <h1>Research</h1>
        <p className="muted">Trending on Solana now, from CoinGecko. Swipe, scroll or use the arrow keys for the next token.</p>
        <div className="research-windows" role="radiogroup" aria-label="Trending over the last">
          <span className="muted">Trending over the last</span>
          {TRENDING_WINDOWS.map((w) => (
            <button key={w} type="button" role="radio" aria-checked={span === w} className={span === w ? "window-chip on" : "window-chip"} onClick={() => span !== w && pickWindow(w, true)}>
              {WINDOW_LABEL[w]}
            </button>
          ))}
        </div>
        {sharedNote === undefined ? null : <p className="muted">{sharedNote}</p>}
      </header>
      <div className="research-wrap">
      <div
        className="research-feed"
        ref={feed}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollTop / Math.max(1, e.currentTarget.clientHeight)))}
      >
        {shown.map((c, i) => (
          <TokenCard key={c.mint} card={c} label={i === 0 && shared !== undefined ? sharedLabel : undefined} index={i} total={shown.length} onNear={onNear} onShare={() => setPick({ kind: "share", card: c })} onPropose={() => setPick({ kind: "propose", card: c })} />
        ))}
        {loading ? <div className="research-slide research-note"><p className="muted">Loading trending tokens from CoinGecko…</p></div> : null}
        {error === undefined ? null : (
          <div className="research-slide research-note">
            <p className="error">{error}</p>
            <button className="btn" type="button" onClick={() => void more()}>
              Try again
            </button>
          </div>
        )}
        {!hasMore && !loading && shown.length > 0 ? <div className="research-slide research-note"><p className="muted">That&apos;s every trending token CoinGecko lists right now. Check back later.</p></div> : null}
        {!loading && error === undefined && shown.length === 0 && !hasMore ? <div className="research-slide research-note"><p className="muted">CoinGecko lists no trending Solana tokens right now.</p></div> : null}
      </div>
      {shown.length > 0 ? (
        <div className="research-nav" aria-label="Move between tokens">
          <button className="btn secondary" type="button" aria-label="Previous token" disabled={at <= 0} onClick={() => step(-1)}>
            ↑
          </button>
          <button className="btn secondary" type="button" aria-label="Next token" disabled={at >= shown.length - 1 && !hasMore} onClick={() => step(1)}>
            ↓
          </button>
        </div>
      ) : null}
      </div>
      <CoinGeckoAttribution pricedAtSec={readAt} />
      <Sheet title={pick?.kind === "propose" ? `Propose ${pick.card.symbol} to a club` : `Share ${pick?.card.symbol ?? ""} to a club`} open={pick !== undefined} onClose={() => setPick(undefined)}>
        {clubs.length === 0 ? (
          <p className="muted">This browser has no clubs yet. Start one, or open your invite link, to share or propose tokens.</p>
        ) : (
          <>
            <p className="muted">
              {pick?.kind === "propose"
                ? "Opens the club's Buy sheet for this token. Members vote on it as on any buy."
                : "Opens the club's chat with this card ready to send. Only members can read it."}
            </p>
            <ul className="pick-list">
              {clubs.map((c) => (
                <li key={c.multisig}>
                  <button className="btn secondary" type="button" onClick={() => choose(c)}>
                    {c.name.trim() === "" ? `Club ${c.multisig.slice(0, 4)}…` : c.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Sheet>
    </section>
  );
}
