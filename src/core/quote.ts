// Dealer quote maths. The club gets floor(asset units) and pays ceil(pay units):
// rounding favours the dealer on both legs, and the spread is explicit.
import { accept, refuse, type Result } from "./errors";
import { MICRO_PER_USD, ceilDiv } from "./money";
import type { PricePoint, Unpriced } from "./nav";
import { isCoinGeckoSource } from "./priceSource";

export interface QuoteInput {
  readonly usdMicro: bigint;
  readonly asset: { readonly mint: string; readonly decimals: number; readonly price: PricePoint | Unpriced | undefined };
  readonly pay: { readonly mint: string; readonly decimals: number; readonly price: PricePoint | Unpriced | undefined };
  readonly spreadBps: number;
  readonly nowSec: number;
  readonly maxAgeSec: number;
  readonly ttlSec: number;
}

export interface QuoteTerms {
  readonly assetMint: string;
  readonly assetUnits: bigint;
  readonly payMint: string;
  readonly payUnits: bigint;
  readonly usdMicro: bigint;
  readonly spreadBps: number;
  readonly assetPrice: PricePoint;
  readonly payPrice: PricePoint;
  readonly expiresAtSec: number;
}

export function priceQuote(q: QuoteInput): Result<QuoteTerms> {
  if (q.usdMicro <= 0n) return refuse("AMOUNT_NOT_POSITIVE", "amount must be above zero");
  if (!Number.isInteger(q.spreadBps) || q.spreadBps < 0 || q.spreadBps > 10_000) {
    throw new RangeError(`spreadBps out of range: ${q.spreadBps}`); // config bug, not a user refusal
  }
  const asset = fresh(q.asset.price, q.asset.mint, q.nowSec, q.maxAgeSec);
  if (!asset.ok) return asset;
  const pay = fresh(q.pay.price, q.pay.mint, q.nowSec, q.maxAgeSec);
  if (!pay.ok) return pay;

  const a = asset.value.usd;
  // assetUnits = floor(usd / assetUsd × 10^dec)
  const assetUnits = (q.usdMicro * 10n ** BigInt(q.asset.decimals) * 10n ** BigInt(a.exponent)) / (a.mantissa * MICRO_PER_USD);
  if (assetUnits === 0n) return refuse("AMOUNT_TOO_SMALL", "amount buys less than one base unit");

  const p = pay.value.usd;
  // payUnits = ceil(usd × (1 + spread) / payUsd × 10^payDec)
  const payUnits = ceilDiv(
    q.usdMicro * BigInt(10_000 + q.spreadBps) * 10n ** BigInt(q.pay.decimals) * 10n ** BigInt(p.exponent),
    10_000n * p.mantissa * MICRO_PER_USD,
  );

  return accept({
    assetMint: q.asset.mint,
    assetUnits,
    payMint: q.pay.mint,
    payUnits,
    usdMicro: q.usdMicro,
    spreadBps: q.spreadBps,
    assetPrice: asset.value,
    payPrice: pay.value,
    expiresAtSec: q.nowSec + q.ttlSec,
  });
}

function fresh(price: PricePoint | Unpriced | undefined, mint: string, nowSec: number, maxAgeSec: number): Result<PricePoint> {
  if (price === undefined) return refuse("PRICE_MISSING", `no price for ${mint}`);
  if (price.kind === "unpriced") return refuse("PRICE_MISSING", `no price for ${mint}: ${price.reason}`);
  if (!isCoinGeckoSource(price.source)) return refuse("PRICE_NOT_COINGECKO", `price for ${mint} came from ${price.source}`);
  const age = nowSec - price.pricedAtSec;
  if (age > maxAgeSec) return refuse("PRICE_STALE", `price for ${mint} is ${age}s old (max ${maxAgeSec}s)`);
  return accept(price);
}
