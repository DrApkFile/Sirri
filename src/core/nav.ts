// Club valuation. A holding without a fresh price makes the NAV `incomplete`:
// it is listed with no value, never counted as zero.
import { valueMicroUsd, type UsdPrice } from "./money";
import { isCoinGeckoSource } from "./priceSource";

export interface Holding {
  readonly mint: string;
  readonly amountBase: bigint;
  readonly decimals: number;
}

export interface PricePoint {
  readonly kind: "priced";
  readonly usd: UsdPrice;
  readonly source: string; // e.g. "coingecko:/simple/token_price/solana"
  readonly pricedAtSec: number; // unix seconds, from the source when it gives one
}

export interface Unpriced {
  readonly kind: "unpriced";
  readonly reason: string;
}

export type PriceLookup = ReadonlyMap<string, PricePoint | Unpriced>;

export type LineValue =
  | { readonly kind: "valued"; readonly microUsd: bigint; readonly price: PricePoint }
  | { readonly kind: "missing"; readonly reason: string }
  | { readonly kind: "stale"; readonly price: PricePoint; readonly ageSec: number };

export interface NavLine {
  readonly holding: Holding;
  readonly value: LineValue;
}

export type Nav =
  | { readonly kind: "complete"; readonly navMicroUsd: bigint; readonly lines: readonly NavLine[] }
  | {
      readonly kind: "incomplete";
      readonly partialMicroUsd: bigint;
      readonly missing: readonly string[];
      readonly lines: readonly NavLine[];
    };

export function valueClub(
  holdings: readonly Holding[],
  prices: PriceLookup,
  nowSec: number,
  maxAgeSec: number,
): Nav {
  const lines: NavLine[] = holdings.map((holding) => ({ holding, value: lineValue(holding, prices.get(holding.mint), nowSec, maxAgeSec) }));
  let total = 0n;
  const missing: string[] = [];
  for (const line of lines) {
    if (line.value.kind === "valued") total += line.value.microUsd;
    else missing.push(line.holding.mint);
  }
  return missing.length === 0
    ? { kind: "complete", navMicroUsd: total, lines }
    : { kind: "incomplete", partialMicroUsd: total, missing, lines };
}

function lineValue(holding: Holding, price: PricePoint | Unpriced | undefined, nowSec: number, maxAgeSec: number): LineValue {
  if (price === undefined) return { kind: "missing", reason: "no price requested for this token" };
  if (price.kind === "unpriced") return { kind: "missing", reason: price.reason };
  if (!isCoinGeckoSource(price.source)) return { kind: "missing", reason: `price not from CoinGecko (${price.source})` };
  const ageSec = nowSec - price.pricedAtSec;
  if (ageSec > maxAgeSec) return { kind: "stale", price, ageSec };
  return { kind: "valued", microUsd: valueMicroUsd(holding.amountBase, holding.decimals, price.usd), price };
}
