import { describe, expect, it } from "vitest";
import { BUY_BAR, checkBuyBar, type BuyBarInput } from "./buyBar";

const NOW = 1_796_800_000;
const GOOD: BuyBarInput = { price: { usd: 0.42, pricedAtSec: NOW - 60 }, mainPoolUsd: 580_194, holders: 19_536, freezeAuthority: "no", mintAuthority: "no", top10Pct: 20.25 };
const failed = (input: BuyBarInput) => checkBuyBar(input, BUY_BAR, NOW).checks.filter((c) => c.result === "fail").map((c) => c.id);

describe("the bar for buying a pasted token", () => {
  it("keeps its thresholds in one place", () => {
    expect(BUY_BAR).toEqual({ maxPriceAgeSec: 3_600, minMainPoolUsd: 100_000, minHolders: 1_000, maxTop10Pct: 60 });
  });
  it("passes a priced, liquid, widely held token with both authorities revoked", () => {
    const bar = checkBuyBar(GOOD, BUY_BAR, NOW);
    expect(bar.pass).toBe(true);
    expect(bar.checks.map((c) => c.result)).toEqual(["pass", "pass", "pass", "pass", "pass", "pass"]);
  });
  it("fails each check at its threshold, and names which failed", () => {
    expect(failed({ ...GOOD, price: undefined })).toEqual(["price"]);
    expect(failed({ ...GOOD, price: { usd: 1, pricedAtSec: NOW - 3_601 } })).toEqual(["price"]);
    expect(failed({ ...GOOD, mainPoolUsd: 99_999 })).toEqual(["liquidity"]);
    expect(failed({ ...GOOD, mainPoolUsd: 100_000 })).toEqual([]);
    expect(failed({ ...GOOD, holders: 999 })).toEqual(["holders"]);
    expect(failed({ ...GOOD, holders: 1_000 })).toEqual([]);
    expect(failed({ ...GOOD, freezeAuthority: "yes" })).toEqual(["freeze"]);
    expect(failed({ ...GOOD, top10Pct: 60.01 })).toEqual(["top10"]);
    expect(failed({ ...GOOD, top10Pct: 60 })).toEqual([]);
  });
  it("fails missing data (never assumes it fine), freeze authority included", () => {
    const none: BuyBarInput = { price: undefined, mainPoolUsd: undefined, holders: undefined, freezeAuthority: "unknown", mintAuthority: "unknown", top10Pct: undefined };
    expect(checkBuyBar(none, BUY_BAR, NOW).pass).toBe(false);
    expect(failed(none)).toEqual(["price", "liquidity", "holders", "freeze", "top10"]);
  });
  it("lets a live or unknown mint authority through as a warning, not a pass", () => {
    for (const mintAuthority of ["yes", "unknown"] as const) {
      const bar = checkBuyBar({ ...GOOD, mintAuthority }, BUY_BAR, NOW);
      expect(bar.pass).toBe(true);
      expect(bar.checks.find((c) => c.id === "mint")?.result).toBe("warn");
    }
  });
});
