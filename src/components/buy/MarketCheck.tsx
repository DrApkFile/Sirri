"use client";
// "Before you vote": what CoinGecko's onchain data says about the token being bought, in plain
// words. The market price on Solana as a reference next to the dealer's, recent buying and
// selling on its biggest pool, how much money is in its markets, and Sirri's own checks.
import { useEffect, useState } from "react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { loadMarketCheck, type MarketCheck as Facts } from "@/lib/club/marketCheck";
import { mirrorByMint } from "@/lib/dealer/inventory";
import Link from "next/link";

const count = (n: number) => n.toLocaleString("en-US");
const usd = (text: string, digits = 2) => `$${Number(text).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const bigUsd = (text: string) => {
  const n = Number(text);
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)} million` : `$${Math.round(n).toLocaleString("en-US")}`;
};

/** The dealer's price against the market's, in plain words; null if either is missing. */
function gapText(dealerUsd: string | undefined, marketUsd: string | undefined): string | null {
  if (dealerUsd === undefined || marketUsd === undefined) return null;
  const d = Number(dealerUsd);
  const m = Number(marketUsd);
  if (!(d > 0) || !(m > 0)) return null;
  const pct = ((d - m) / m) * 100;
  if (Math.abs(pct) < 0.005) return "the same as the trading partner's";
  return `the trading partner's is ${Math.abs(pct).toFixed(2)}% ${pct > 0 ? "higher" : "lower"}`;
}

export function MarketCheck({ assetMint, dealerUsd }: { assetMint: string; dealerUsd?: string }) {
  const mirror = mirrorByMint(assetMint);
  const [facts, setFacts] = useState<Facts | "loading">("loading");
  const mainnet = mirror?.pricedBy.mainnetMint;

  useEffect(() => {
    if (mainnet === undefined) return;
    let cancelled = false;
    void loadMarketCheck(mainnet).then((f) => {
      if (!cancelled) setFacts(f);
    });
    return () => {
      cancelled = true;
    };
  }, [mainnet]);

  if (mirror === undefined) return null;
  const name = mirror.realName;
  if (facts === "loading") return <p className="muted">Checking {name}&apos;s market with CoinGecko…</p>;
  const pool = facts.pools?.topPool;
  const gap = gapText(dealerUsd, facts.pools?.priceUsd);
  return (
    <div className="card">
      <h3>Before you vote: {name}</h3>
      <table>
        <tbody>
          <tr>
            <td>Market price on Solana</td>
            <td className="num">
              {facts.pools?.priceUsd === undefined ? "—" : usd(facts.pools.priceUsd)}
              {gap === null ? null : <span className="muted"> ({gap})</span>}
            </td>
          </tr>
          <tr>
            <td>Last hour on its biggest market{pool === undefined ? "" : ` (${pool.name})`}</td>
            <td className="num">{pool?.h1 === undefined ? "—" : `${count(pool.h1.buys)} buys, ${count(pool.h1.sells)} sells`}</td>
          </tr>
          <tr>
            <td>Last 24 hours there</td>
            <td className="num">
              {pool?.h24 === undefined
                ? "—"
                : `${count(pool.h24.buys)} buys, ${count(pool.h24.sells)} sells${pool.h24.sellers === undefined ? "" : ` (${count(pool.h24.sellers)} sellers)`}`}
            </td>
          </tr>
          <tr>
            <td>Holders, last 30 days</td>
            <td className="num">
              {facts.holders === undefined
                ? "—"
                : `${count(facts.holders.first.value)} → ${count(facts.holders.last.value)} (${facts.holders.changePct > 0 ? "+" : ""}${facts.holders.changePct.toFixed(1)}%)`}
            </td>
          </tr>
          <tr>
            <td>Held by its developer</td>
            <td className="num">{typeof facts.developerHoldingPct === "string" ? `${Number(facts.developerHoldingPct).toFixed(2)}% of supply` : "—"}</td>
          </tr>
          <tr>
            <td>Money in its markets</td>
            <td className="num">{facts.pools?.totalReserveUsd === undefined ? "—" : bigUsd(facts.pools.totalReserveUsd)}</td>
          </tr>
        </tbody>
      </table>
      {facts.vetting.kind === "no_warnings" ? (
        <p>No warnings from our checks.</p>
      ) : (
        <ul>
          {facts.vetting.reasons.map((r) => (
            <li key={r.text} className={r.level === "warn" ? "error" : "muted"}>
              {r.level === "warn" ? "Warning: " : "Unknown: "}
              {r.text}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        These are the real numbers for {name}. On the test network the club buys a test mirror of it. The warnings are Sirri&apos;s own checks on CoinGecko data, not CoinGecko ratings.{" "}
        <Link href={`/trail/${mirror.pricedBy.mainnetMint}`}>See its trail</Link>
      </p>
      <CoinGeckoAttribution pricedAtSec={facts.readAtSec} />
      <details>
        <summary className="muted">Details</summary>
        <p className="muted mono">
          Sources: /onchain/networks/solana/tokens/…/info, …/top_holders, …/holders_chart?days=30, …/tokens/multi/…?include=top_pools
          {facts.vetting.kind === "warnings" ? null : ` · checked: ${facts.vetting.checked.join(", ")}`}
        </p>
      </details>
    </div>
  );
}
