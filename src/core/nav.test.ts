import { describe, expect, it } from "vitest";
import { valueClub, type PricePoint } from "./nav";

const NOW = 1_800_000_000;
const priced = (usd: string, ageSec = 0): PricePoint => {
  const [whole, frac = ""] = usd.split(".");
  return { kind: "priced", usd: { mantissa: BigInt((whole ?? "0") + frac), exponent: frac.length }, source: "coingecko:/simple/price", pricedAtSec: NOW - ageSec };
};

describe("A01 NAV never counts an unpriced holding as zero", () => {
  it("A01: a holding with no price makes the NAV incomplete and is listed as missing", () => {
    const nav = valueClub(
      [
        { mint: "SPY", amountBase: 2_000_000n, decimals: 6 },
        { mint: "MYSTERY", amountBase: 5n, decimals: 0 },
      ],
      new Map([["SPY", priced("700")]]),
      NOW,
      300,
    );
    expect(nav.kind).toBe("incomplete");
    if (nav.kind !== "incomplete") return;
    expect(nav.missing).toEqual(["MYSTERY"]);
    expect(nav.partialMicroUsd).toBe(1_400_000_000n);
    expect(nav.lines[1]?.value.kind).toBe("missing");
  });

  it("A01: an explicitly unpriced holding keeps its reason", () => {
    const nav = valueClub([{ mint: "X", amountBase: 1n, decimals: 0 }], new Map([["X", { kind: "unpriced", reason: "CoinGecko has no USD price for it" }]]), NOW, 300);
    expect(nav.lines[0]?.value).toEqual({ kind: "missing", reason: "CoinGecko has no USD price for it" });
  });

  it("A01: a stale price makes the NAV incomplete", () => {
    const nav = valueClub([{ mint: "SPY", amountBase: 1_000_000n, decimals: 6 }], new Map([["SPY", priced("700", 301)]]), NOW, 300);
    expect(nav.kind).toBe("incomplete");
    expect(nav.lines[0]?.value.kind).toBe("stale");
  });

  it("is complete when every holding has a fresh price", () => {
    const nav = valueClub(
      [
        { mint: "SPY", amountBase: 1_000_000n, decimals: 6 },
        { mint: "SOL", amountBase: 2_000_000_000n, decimals: 9 },
      ],
      new Map([
        ["SPY", priced("700.5")],
        ["SOL", priced("150", 300)],
      ]),
      NOW,
      300,
    );
    expect(nav).toMatchObject({ kind: "complete", navMicroUsd: 1_000_500_000n });
  });

  it("an empty club is complete at zero", () => {
    expect(valueClub([], new Map(), NOW, 300)).toMatchObject({ kind: "complete", navMicroUsd: 0n });
  });
});
