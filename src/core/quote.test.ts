import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { priceQuote, type QuoteInput } from "./quote";
import type { PricePoint } from "./nav";

const NOW = 1_800_000_000;
const p = (mantissa: bigint, exponent: number, ageSec = 0): PricePoint => ({ kind: "priced", usd: { mantissa, exponent }, source: "coingecko:/simple/price", pricedAtSec: NOW - ageSec });

const base: QuoteInput = {
  usdMicro: 2_000_000n, // $2
  asset: { mint: "tSPYx", decimals: 6, price: p(700n, 0) }, // $700
  pay: { mint: "SOL", decimals: 9, price: p(150n, 0) }, // $150
  spreadBps: 50,
  nowSec: NOW,
  maxAgeSec: 300,
  ttlSec: 60,
};

describe("A04 quote refuses stale or missing prices", () => {
  it("A04: refuses a missing asset price", () => {
    expect(priceQuote({ ...base, asset: { ...base.asset, price: undefined } })).toMatchObject({ ok: false, code: "PRICE_MISSING" });
  });
  it("A04: refuses an unpriced pay asset", () => {
    expect(priceQuote({ ...base, pay: { ...base.pay, price: { kind: "unpriced", reason: "x" } } })).toMatchObject({ ok: false, code: "PRICE_MISSING" });
  });
  it("A04: refuses a stale price", () => {
    expect(priceQuote({ ...base, asset: { ...base.asset, price: p(700n, 0, 301) } })).toMatchObject({ ok: false, code: "PRICE_STALE" });
  });
});

describe("quote maths", () => {
  it("matches the T6 hand calculation: $2 of a $700 asset at 6 dp, paid in $150 SOL with 0.5% spread", () => {
    const r = priceQuote(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.assetUnits).toBe(2857n); // floor(2/700 × 1e6)
    expect(r.value.payUnits).toBe(13_400_000n); // ceil(2 × 1.005 / 150 × 1e9) = 13,400,000
    expect(r.value.expiresAtSec).toBe(NOW + 60);
  });
  it("refuses an amount that buys less than one base unit", () => {
    expect(priceQuote({ ...base, usdMicro: 1n })).toMatchObject({ ok: false, code: "AMOUNT_TOO_SMALL" });
  });
  it("rounding favours the dealer: asset value delivered ≤ usd ≤ value paid", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1_000n, max: 10n ** 12n }),
        fc.bigInt({ min: 1n, max: 10n ** 9n }),
        fc.integer({ min: 0, max: 6 }),
        fc.bigInt({ min: 1n, max: 10n ** 9n }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 500 }),
        (usdMicro, am, ae, pm, pe, spreadBps) => {
          const r = priceQuote({ ...base, usdMicro, spreadBps, asset: { ...base.asset, price: p(am, ae) }, pay: { ...base.pay, price: p(pm, pe) } });
          if (!r.ok) return;
          // delivered value (micro) = units × am / 10^ae / 10^6 × 1e6 ; compare scaled integers
          const deliveredScaled = r.value.assetUnits * am * 1_000_000n; // × 10^(ae+dec) to compare
          expect(deliveredScaled <= usdMicro * 10n ** BigInt(ae) * 10n ** 6n).toBe(true);
          const paidScaled = r.value.payUnits * pm * 1_000_000n * 10_000n;
          expect(paidScaled >= usdMicro * BigInt(10_000 + spreadBps) * 10n ** BigInt(pe) * 10n ** 9n).toBe(true);
        },
      ),
    );
  });
});
