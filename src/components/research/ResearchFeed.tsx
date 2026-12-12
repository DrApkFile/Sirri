"use client";
// The Research tab: what's trending on Solana right now, one token card at a time (swipe or
// scroll up for the next), starting from CoinGecko's trending pools. Each card is scored from
// CoinGecko's GT Score and Sirri's buy bar. "Share to club" posts the card into a club's chat;
// "Propose to club" opens that club's Buy sheet for the token (the normal vote follows).
import { useCallback, useEffect, useRef, useState } from "react";
import { loadClubs, type StoredClub } from "@/lib/club/store";
import { cardData, readFeed, stashShare, type ResearchCard } from "@/lib/research/client";
import { Sheet } from "@/components/ui/Sheet";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { TokenCard } from "./TokenCard";

type Pick = { kind: "share" | "propose"; card: ResearchCard } | undefined;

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

  const more = useCallback(async () => {
    if (busy.current || !hasMore) return;
    busy.current = true;
    setLoading(true);
    const next = page + 1;
    const r = await readFeed(next);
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
  }, [page, hasMore]);

  useEffect(() => {
    setClubs(loadClubs());
    void more();
    // first page only; later pages load as the feed nears its end
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onNear = useCallback(
    (i: number) => {
      if (i >= cards.length - 3) void more();
    },
    [cards.length, more],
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
        <p className="muted">Trending on Solana now, from CoinGecko. Scroll for the next token.</p>
      </header>
      <div className="research-feed">
        {cards.map((c, i) => (
          <TokenCard key={c.mint} card={c} index={i} total={cards.length} onNear={onNear} onShare={() => setPick({ kind: "share", card: c })} onPropose={() => setPick({ kind: "propose", card: c })} />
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
        {!hasMore && !loading && cards.length > 0 ? <div className="research-slide research-note"><p className="muted">That&apos;s every trending token CoinGecko lists right now. Check back later.</p></div> : null}
        {!loading && error === undefined && cards.length === 0 && !hasMore ? <div className="research-slide research-note"><p className="muted">CoinGecko lists no trending Solana tokens right now.</p></div> : null}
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
