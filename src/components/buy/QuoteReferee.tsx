"use client";
// The dealer's price next to CoinGecko's (PRD §3.3 step 2, task 5's referee): what the club
// pays and gets, the CoinGecko prices the dealer used with their time, the dealer's fee, and
// this browser's own CoinGecko read of the same asset for comparison.
import { formatUsd, parseUsdPrice, usdPriceText, valueMicroUsd } from "@/core/money";
import type { PricePoint, Unpriced } from "@/core/nav";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { LocalAmount } from "@/components/LocalCurrency";
import { formatAmount } from "@/lib/club/snapshot";
import { PAY_ASSET, mirrorByMint } from "@/lib/dealer/inventory";

export interface RefereeTerms {
  readonly quote: { readonly assetMint: string; readonly assetUnits: string; readonly payUnits: string };
  readonly terms: {
    readonly usdMicro: string;
    readonly spreadBps: number;
    readonly asset: { readonly symbol: string; readonly usd: string; readonly source: string; readonly pricedAtSec: number };
    readonly pay: { readonly symbol: string; readonly usd: string; readonly source: string; readonly pricedAtSec: number };
  };
}

const at = (sec: number) => new Date(sec * 1000).toLocaleTimeString();

/** Basis points between the dealer's price and ours, or null when either is missing. */
function gapBps(dealerUsd: string, own: PricePoint | Unpriced | undefined): bigint | null {
  const dealer = parseUsdPrice(dealerUsd);
  if (!dealer.ok || own === undefined || own.kind === "unpriced") return null;
  const a = valueMicroUsd(10n ** 18n, 18, dealer.value);
  const b = valueMicroUsd(10n ** 18n, 18, own.usd);
  if (b === 0n) return null;
  return ((a - b) * 10_000n) / b;
}

export function QuoteReferee({ offer, ownPrice }: { offer: RefereeTerms; ownPrice: PricePoint | Unpriced | undefined }) {
  const mirror = mirrorByMint(offer.quote.assetMint);
  const decimals = mirror?.decimals ?? 0;
  const { terms } = offer;
  const gap = gapBps(terms.asset.usd, ownPrice);
  const fee = `${(terms.spreadBps / 100).toFixed(2)}%`;
  return (
    <div>
      <table>
        <tbody>
          <tr>
            <td>The club gets</td>
            <td className="num">
              {formatAmount(BigInt(offer.quote.assetUnits), decimals)} {terms.asset.symbol} (test mirror)
            </td>
          </tr>
          <tr>
            <td>The club pays</td>
            <td className="num">
              {formatAmount(BigInt(offer.quote.payUnits), PAY_ASSET.decimals)} SOL (for {formatUsd(BigInt(terms.usdMicro))}
              <LocalAmount microUsd={BigInt(terms.usdMicro)} /> plus the trading partner&apos;s {fee} fee)
            </td>
          </tr>
          <tr>
            <td>CoinGecko price the trading partner used</td>
            <td className="num">
              {mirror?.symbol.replace(/^t/, "") ?? terms.asset.symbol} ${terms.asset.usd} at {at(terms.asset.pricedAtSec)}; SOL ${terms.pay.usd} at {at(terms.pay.pricedAtSec)}
            </td>
          </tr>
          <tr>
            <td>CoinGecko price this browser read</td>
            <td className="num">
              {ownPrice === undefined || ownPrice.kind === "unpriced" ? "—" : `$${usdPriceText(ownPrice.usd)} at ${at(ownPrice.pricedAtSec)}`}
              {gap === null ? null : gap === 0n ? " (same price)" : ` (the trading partner's is ${gap > 0n ? "higher" : "lower"} by ${(Number(gap < 0n ? -gap : gap) / 100).toFixed(2)}%)`}
            </td>
          </tr>
        </tbody>
      </table>
      {mirror === undefined ? null : <p className="muted">{`${mirror.symbol} is a test mirror on the test network: it copies the price of the real ${mirror.realName}.`}</p>}
      <CoinGeckoAttribution pricedAtSec={Math.min(terms.asset.pricedAtSec, terms.pay.pricedAtSec)} />
      <details>
        <summary className="muted">Details</summary>
        <p className="muted mono">
          Sources: {terms.asset.source}, {terms.pay.source}
        </p>
      </details>
    </div>
  );
}

