// The /trail preview image's words: from the bar read only, "—" when missing.
import { describe, expect, it } from "vitest";
import { checkBuyBar, BUY_BAR } from "@/core/buyBar";
import { parseUsdPrice } from "@/core/money";
import { shareCard } from "./shareCard";
import type { BarReport } from "@/lib/dealer/barServer";

const NOW = 1_800_000_000;
const good = checkBuyBar({ price: { usd: 1, pricedAtSec: NOW }, mainPoolUsd: 500_000, holders: 5_000, freezeAuthority: "no", mintAuthority: "no", top10Pct: 20 }, BUY_BAR, NOW);
const bad = checkBuyBar({ price: undefined, mainPoolUsd: undefined, holders: undefined, freezeAuthority: "unknown", mintAuthority: "unknown", top10Pct: undefined }, BUY_BAR, NOW);
const usd = parseUsdPrice("1.25");

function report(over: Partial<BarReport>): BarReport {
  return { bar: good, identity: { name: "dogwifhat", symbol: "WIF", decimals: 6, coingeckoId: null }, price: usd.ok ? { kind: "priced", usd: usd.value, source: "test", pricedAtSec: NOW } : undefined, gtScore: 80, info: undefined, pools: undefined, ...over };
}

describe("trail share card", () => {
  it("shows name, price, score and that a club can buy it", () => {
    expect(shareCard(report({}))).toMatchObject({ title: "dogwifhat", symbol: "WIF", score: "Score 90 · Healthy", bar: "A club can buy it on Sirri", band: "healthy" });
    expect(shareCard(report({})).price).toContain("1.25");
  });
  it("no GT Score means no score; a failed bar says so", () => {
    expect(shareCard(report({ gtScore: undefined, bar: bad }))).toMatchObject({ score: "Score —", bar: "Doesn't pass Sirri's buy bar", band: "none" });
  });
  it("an unreadable token makes a plain card, nothing made up", () => {
    expect(shareCard(report({ identity: undefined, price: undefined, bar: bad })).bar).toBe("Sirri's buy bar: —");
    expect(shareCard(undefined)).toEqual({ title: "Token trail", symbol: "", price: "—", score: "Score —", bar: "Sirri's buy bar: —", band: "none" });
  });
});
