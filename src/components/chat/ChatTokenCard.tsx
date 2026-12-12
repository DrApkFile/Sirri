"use client";
// A token card shared from the Research tab, as it shows in the club's chat: what the sharer saw
// (CoinGecko's price and 24 h move, Sirri's score) and when, with the token's trail and, if it
// passed Sirri's bar when shared, a buy proposal for this club. The Buy sheet checks the bar again.
import Link from "next/link";
import type { TokenCardData } from "@/lib/club/chat";
import { pctText, priceText } from "@/lib/research/format";
import { ScoreBadge, bandFor } from "@/components/research/ScoreBadge";

export function ChatTokenCard({ card, multisig }: { card: TokenCardData; multisig: string }) {
  const when = new Date(card.readAtSec * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="chat-card">
      <div className="chat-card-top">
        <strong>{card.symbol === "" ? card.name : card.symbol}</strong>
        <ScoreBadge score={{ score: card.score ?? undefined, band: bandFor(card.score) }} compact />
      </div>
      <span className="muted">{card.name}</span>
      <div className="chat-card-price">
        <span>{priceText(card.priceUsd)}</span>
        <span className={card.change24hPct === null ? "muted" : card.change24hPct >= 0 ? "change-up" : "change-down"}>{pctText(card.change24hPct)} 24 h</span>
      </div>
      <p className="muted">CoinGecko figures when shared, {when}.</p>
      <div className="chat-card-links">
        <Link href={`/trail/${card.mint}`}>See its trail</Link>
        {card.buyable ? <Link href={`/club/${multisig}?buy=${card.mint}`}>Propose a buy</Link> : <span className="muted">Didn&apos;t pass Sirri&apos;s bar when shared</span>}
      </div>
    </div>
  );
}
