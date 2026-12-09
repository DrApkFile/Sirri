// The buy bar's input from CoinGecko replies, the same in the browser (trail page) and on the
// server (before it makes a mirror). Missing pieces stay undefined: the bar fails them.
import type { BuyBarInput } from "@/core/buyBar";
import type { PricePoint, Unpriced } from "@/core/nav";
import type { PoolFacts } from "@/lib/coingecko/market";
import type { TrailInfo } from "@/lib/coingecko/trail";

const usdNumber = (p: PricePoint): number => Number(p.usd.mantissa) / 10 ** p.usd.exponent;

export function barInput(price: PricePoint | Unpriced | undefined, pools: PoolFacts | undefined, info: TrailInfo | undefined): BuyBarInput {
  const reserve = pools?.topPool?.reserveUsd;
  return {
    price: price?.kind === "priced" ? { usd: usdNumber(price), pricedAtSec: price.pricedAtSec } : undefined,
    mainPoolUsd: reserve === undefined ? undefined : Number(reserve),
    holders: info?.holders,
    freezeAuthority: info?.freezeAuthority ?? "unknown",
    mintAuthority: info?.mintAuthority ?? "unknown",
    top10Pct: info?.top10Pct,
  };
}
