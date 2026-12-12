"use client";
// One Research card, full height: the token, its score (CoinGecko's GT Score + Sirri's bar),
// price, 24 h and 7 d moves, a 30-day chart, market cap and volume, and the two actions. The
// chart loads when the card comes into view.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ChartPoint } from "@/lib/coingecko/charts";
import { readCloses, weekMove, type ResearchCard } from "@/lib/research/client";
import { compactUsd, countText, pctText, priceText } from "@/lib/research/format";
import { Sparkline } from "@/components/charts/Sparkline";
import { ScoreBadge } from "./ScoreBadge";

const MARK = { pass: "✓", warn: "!", fail: "✕" } as const;

export function TokenCard({
  card,
  index,
  total,
  onNear,
  onShare,
  onPropose,
  label,
}: {
  card: ResearchCard;
  /** A tag over the card, such as "Shared in chat · No longer trending". */
  label?: string;
  index: number;
  total: number;
  onNear: (index: number) => void;
  onShare: () => void;
  onPropose: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const [closes, setCloses] = useState<ChartPoint[] | undefined | "loading">("loading");

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          onNear(index);
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [index, onNear]);

  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    void readCloses(card.mint).then((c) => {
      if (!cancelled) setCloses(c);
    });
    return () => {
      cancelled = true;
    };
  }, [seen, card.mint]);

  const points = closes === "loading" ? undefined : closes;
  const week = weekMove(points);
  const buyable = card.bar?.pass === true;
  const failed = card.bar?.checks.filter((c) => c.result === "fail") ?? [];
  const up = (card.change24hPct ?? 0) >= 0;

  return (
    <article className="research-slide token-card" ref={ref} aria-label={`${card.name} (${card.symbol}), ${index + 1} of ${total}`}>
      {label === undefined ? null : <p className="tc-label">{label}</p>}
      <div className="tc-top">
        {card.imageUrl === null ? <span className="tc-logo tc-logo-empty" aria-hidden="true">{card.symbol.slice(0, 1)}</span> : <img className="tc-logo" src={card.imageUrl} alt="" width={48} height={48} />}
        <div className="tc-name">
          <h2>{card.symbol === "" ? card.name : card.symbol}</h2>
          <p className="muted">{card.name}</p>
        </div>
        <ScoreBadge score={card.score} />
      </div>

      <div className="tc-price">
        <span className="tc-big">{priceText(card.priceUsd)}</span>
        <span className={card.change24hPct === null ? "muted" : up ? "change-up" : "change-down"}>{pctText(card.change24hPct)} 24 h</span>
        <span className={week === undefined ? "muted" : week >= 0 ? "change-up" : "change-down"}>{closes === "loading" ? "…" : pctText(week)} 7 d</span>
      </div>

      <div className="tc-chart">{closes === "loading" ? <span className="muted">Loading the 30-day chart…</span> : <Sparkline points={points} label={`${card.symbol} price`} />}</div>

      <dl className="tc-facts">
        <div>
          <dt>Market cap</dt>
          <dd>{compactUsd(card.marketCapUsd ?? card.fdvUsd)}</dd>
        </div>
        <div>
          <dt>Volume, 24 h</dt>
          <dd>{compactUsd(card.volume24hUsd)}</dd>
        </div>
        <div>
          <dt>Holders</dt>
          <dd>{countText(card.holders)}</dd>
        </div>
        <div>
          <dt>Top 10 own</dt>
          <dd>{card.top10Pct === null ? "—" : `${card.top10Pct.toFixed(1)}%`}</dd>
        </div>
      </dl>

      {card.bar === null ? (
        <p className="muted tc-bar">We couldn&apos;t check it against Sirri&apos;s bar just now.</p>
      ) : (
        <details className="tc-bar">
          <summary>
            Sirri&apos;s bar: {card.score?.barPassed ?? 0} of {card.score?.barTotal ?? card.bar.checks.length} pass{card.score !== null && card.score.barWarned > 0 ? `, ${card.score.barWarned} warning` : ""}
            {card.score?.gtScore === undefined ? " · no GT Score from CoinGecko" : ` · GT Score ${Math.round(card.score.gtScore)}`}
          </summary>
          <ul className="bar-checks">
            {card.bar.checks.map((c) => (
              <li key={c.id} className={`bar-${c.result}`}>
                <span className="bar-mark" aria-hidden="true">{MARK[c.result]}</span> {c.text}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="tc-actions">
        <button className="btn secondary" type="button" onClick={onShare}>
          Share to club
        </button>
        <button className="btn" type="button" disabled={!buyable} onClick={onPropose} aria-describedby={buyable ? undefined : `why-${card.mint}`}>
          Propose to club
        </button>
        <Link className="link-btn" href={`/trail/${card.mint}`}>
          See its trail
        </Link>
      </div>
      {buyable ? null : (
        <p className="muted tc-why" id={`why-${card.mint}`}>
          {card.bar === null ? "Can't propose: we couldn't check it against Sirri's bar." : `Can't propose: ${failed.map((c) => c.text.replace(/\.$/, "").toLowerCase()).join("; ")}.`}
        </p>
      )}
    </article>
  );
}
