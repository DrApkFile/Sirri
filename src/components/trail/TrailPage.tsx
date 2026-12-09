"use client";
// A token's trail: what CoinGecko's onchain data shows about it, as facts in plain words.
import { useEffect, useState } from "react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { isSolanaAddress } from "@/lib/trail/mint";
import { coingeckoKnows, type Known } from "@/lib/trail/lookup";
import { mainnetToken, shortAddress } from "@/lib/trail/links";

export const TRAIL_HEADER = "Every token leaves a trail on chain. This is what CoinGecko's data shows.";

export function TrailPage({ mint }: { mint: string }) {
  const valid = isSolanaAddress(mint);
  const [known, setKnown] = useState<Known | "loading">("loading");

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    void coingeckoKnows(mint).then((k) => {
      if (!cancelled) setKnown(k);
    });
    return () => {
      cancelled = true;
    };
  }, [mint, valid]);

  if (!valid) {
    return (
      <section className="card">
        <h1>Token trail</h1>
        <p className="error">That isn&apos;t a Solana token address.</p>
      </section>
    );
  }
  const title = known !== "loading" && known.kind === "known" ? [known.name, known.symbol === undefined ? undefined : `(${known.symbol})`].filter(Boolean).join(" ") : "—";
  return (
    <>
      <div className="page-head">
        <h1>{known === "loading" ? "Token trail" : title}</h1>
      </div>
      <p className="lede">{TRAIL_HEADER}</p>
      <p className="muted">
        Token{" "}
        <a href={mainnetToken(mint)} target="_blank" rel="noreferrer">
          {shortAddress(mint)}
        </a>{" "}
        on Solana
      </p>
      {known === "loading" ? <p className="muted">Asking CoinGecko…</p> : null}
      {known !== "loading" && known.kind === "unknown" ? <p className="error">CoinGecko doesn&apos;t know this token, so there&apos;s no trail to show.</p> : null}
      {known !== "loading" && known.kind === "unreachable" ? <p className="error">Couldn&apos;t reach CoinGecko. Try again in a moment.</p> : null}
      <CoinGeckoAttribution />
    </>
  );
}
