"use client";
// The outcome of completing a buy, with the Solscan link and what outsiders can see there.
import { formatAmount } from "@/lib/club/snapshot";
import { mirrorByMint } from "@/lib/dealer/inventory";
import { solscanTx } from "@/lib/network";
import type { SendOutcome } from "@/lib/solana/browser";

export function SettleResult({ outcome, units, mint }: { outcome: SendOutcome; units: string | undefined; mint: string | undefined }) {
  const mirror = mint === undefined ? undefined : mirrorByMint(mint);
  const link = (
    <a href={solscanTx(outcome.signature)} target="_blank" rel="noreferrer">
      Solscan
    </a>
  );
  if (outcome.kind === "failed") {
    return <p className="error">The buy didn&apos;t go through on Solana ({outcome.error}). Nothing moved on either side: the club kept its money and the trading partner kept its tokens. {link}</p>;
  }
  if (outcome.kind === "unknown") {
    return <p className="notice">We couldn&apos;t confirm the buy yet. Check {link} before trying again; it can only land once.</p>;
  }
  return (
    <div className="notice">
      <p>
        Bought. {units === undefined || mirror === undefined ? "" : `${formatAmount(BigInt(units), mirror.decimals)} ${mirror.symbol} (test mirror) is now in the club. `}
        Completed: the club&apos;s payment and the trading partner&apos;s delivery went through together, in one transaction. {link}
      </p>
      <p className="muted">What outsiders see on Solscan: your club and its trading partner took part in one private transaction. They don&apos;t see which token was bought or how much.</p>
    </div>
  );
}
