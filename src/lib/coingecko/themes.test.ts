// Theme discovery from CoinGecko categories and markets: biggest first, missing numbers stay
// null (shown as "—"), and old clubs' "xstocks" theme still finds its category.
import { describe, expect, it } from "vitest";
import { findCategory, marketsPath, parseCategories, parseMarkets, themeCategory, trendingCategories } from "./themes";
import { allowCgCall } from "./allowlist";

// Trimmed from live replies, 8 Dec 2026.
const categories = [
  { id: "smart-contract-platform", name: "Smart Contract Platform", market_cap: 1391090811169.9094, market_cap_change_24h: 0.85 },
  { id: "solana-ecosystem", name: "Solana Ecosystem", market_cap: null, market_cap_change_24h: null },
  { id: "xstocks-ecosystem", name: "BackedFi xStocks Ecosystem", market_cap: 972491706.2871512, market_cap_change_24h: -1.5512574393147367 },
  { id: "tokenized-stock", name: "Tokenized Stocks", market_cap: 2568657973.1746874, market_cap_change_24h: 0.567 },
];
const markets = [
  { id: "nvidia-xstock", symbol: "nvdax", name: "NVIDIA xStock", current_price: 130.96, price_change_percentage_24h: -4.36917, market_cap: 119395629, last_updated: "2026-12-08T01:18:57.000Z" },
  { id: "sp500-xstock", symbol: "spyx", name: "SP500 xStock", current_price: 720.08, price_change_percentage_24h: -0.77293, market_cap: 81431326, last_updated: "2026-12-08T01:18:57.000Z" },
  { id: "new-xstock", symbol: "newx", name: "New xStock", current_price: null, price_change_percentage_24h: null, market_cap: null, last_updated: null },
];

describe("theme discovery (CoinGecko categories and markets)", () => {
  it("lists categories biggest first, leaving out ones without a market cap", () => {
    expect(parseCategories(categories, 2)?.map((c) => c.id)).toEqual(["smart-contract-platform", "tokenized-stock"]);
    expect(parseCategories(categories, 10)?.map((c) => c.id)).not.toContain("solana-ecosystem");
  });
  it("finds one category, nulls kept", () => {
    expect(findCategory(categories, "solana-ecosystem")).toEqual({ id: "solana-ecosystem", name: "Solana Ecosystem", marketCapUsd: null, change24hPct: null });
  });
  it("reads a theme's biggest tokens; a missing price is null, never 0", () => {
    const t = parseMarkets(markets);
    expect(t?.[1]).toEqual({ id: "sp500-xstock", symbol: "SPYX", name: "SP500 xStock", priceUsd: 720.08, change24hPct: -0.77293, lastUpdated: "2026-12-08T01:18:57.000Z" });
    expect(t?.[2]?.priceUsd).toBeNull();
    expect(parseMarkets({ error: "x" })).toBeUndefined();
  });
  it("maps old clubs' theme and refuses odd ones", () => {
    expect(themeCategory("xstocks")).toBe("xstocks-ecosystem");
    expect(themeCategory("solana-ecosystem")).toBe("solana-ecosystem");
    expect(themeCategory("../etc")).toBeUndefined();
  });
  it("the markets call it makes passes the proxy's allowlist", () => {
    const url = new URL(`http://x${marketsPath("xstocks-ecosystem")}`);
    expect(allowCgCall(url.pathname.slice(1).split("/"), url.searchParams).ok).toBe(true);
    expect(allowCgCall(["coins", "markets"], new URLSearchParams("vs_currency=usd&per_page=250")).ok).toBe(false);
  });
});

describe("trending themes", () => {
  it("biggest 24 h move first, either way, among categories of a real size", () => {
    expect(trendingCategories(categories, 2, 1_000_000_000)?.map((c) => c.id)).toEqual(["smart-contract-platform", "tokenized-stock"]);
    expect(trendingCategories(categories, 5, 100_000_000)?.[0]?.id).toBe("xstocks-ecosystem");
  });
});
