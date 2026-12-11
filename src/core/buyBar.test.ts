import { describe, expect, it } from "vitest";
import { BUY_BAR, XSTOCK_BAR, checkBuyBar, type BuyBarInput } from "./buyBar";

const NOW = 1_796_800_000;
const GOOD: BuyBarInput = { price: { usd: 0.42, pricedAtSec: NOW - 60 }, mainPoolUsd: 580_194, holders: 19_536, freezeAuthority: "no", mintAuthority: "no", top10Pct: 20.25 };
const failed = (input: BuyBarInput) => checkBuyBar(input, BUY_BAR, NOW).checks.filter((c) => c.result === "fail").map((c) => c.id);

describe("the bar for buying a pasted token", () => {
  it("keeps its thresholds in one place", () => {
    expect(BUY_BAR).toEqual({ maxPriceAgeSec: 3_600, minMainPoolUsd: 100_000, minHolders: 1_000, maxTop10Pct: 60, kind: "token" });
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

describe("the bar for tokenized stocks (D15)", () => {
  const result = (input: BuyBarInput) => checkBuyBar(input, XSTOCK_BAR, NOW);
  const STOCK: BuyBarInput = { ...GOOD, freezeAuthority: "yes", mintAuthority: "yes", top10Pct: 67 };
  it("differs from the token bar only in the holder cap and the freeze authority", () => {
    expect(XSTOCK_BAR).toEqual({ ...BUY_BAR, maxTop10Pct: 80, kind: "xstock" });
  });
  it("allows the issuer's freeze authority, read or unread, as a warning", () => {
    for (const freezeAuthority of ["yes", "unknown"] as const) {
      const bar = result({ ...STOCK, freezeAuthority });
      expect(bar.pass).toBe(true);
      expect(bar.checks.find((c) => c.id === "freeze")?.result).toBe("warn");
    }
  });
  it("still fails the same input under the token bar", () => {
    expect(checkBuyBar(STOCK, BUY_BAR, NOW).checks.filter((c) => c.result === "fail").map((c) => c.id)).toEqual(["freeze", "top10"]);
  });
  it("caps the 10 largest holders at 80% and says it is the stock bar", () => {
    expect(result({ ...STOCK, top10Pct: 80 }).pass).toBe(true);
    const over = result({ ...STOCK, top10Pct: 94.6 });
    expect(over.pass).toBe(false);
    expect(over.checks.find((c) => c.id === "top10")?.text).toBe("Its 10 largest holders own 94.6%; the bar for tokenized stocks is 80%.");
  });
  it("keeps every other check as strict as the token bar, missing data included", () => {
    expect(result({ ...STOCK, mainPoolUsd: 2_000 }).pass).toBe(false);
    expect(result({ ...STOCK, holders: 999 }).pass).toBe(false);
    expect(result({ ...STOCK, price: { usd: 1, pricedAtSec: NOW - 7_200 } }).pass).toBe(false);
    expect(result({ ...STOCK, top10Pct: undefined }).pass).toBe(false);
  });
});
