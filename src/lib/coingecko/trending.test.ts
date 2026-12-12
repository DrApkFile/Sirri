import { describe, expect, it } from "vitest";
import { isTrendingWindow, NOT_A_CARD, parseTrending, trendingPath } from "./trending";

const SOL = "So11111111111111111111111111111111111111112";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const pool = (address: string, base: string, quote: string, extra: Record<string, unknown> = {}) => ({
  id: `solana_${address}`,
  type: "pool",
  attributes: {
    name: "X / SOL",
    address,
    base_token_price_usd: "1.5",
    quote_token_price_usd: "140.2",
    fdv_usd: "1500000000",
    market_cap_usd: "1400000000",
    reserve_in_usd: "2500000.12",
    pool_created_at: "2024-01-01T00:00:00Z",
    volume_usd: { h24: "9000000" },
    price_change_percentage: { h1: "-0.5", h24: "12.25" },
    transactions: { h24: { buys: 1000, sells: 900, buyers: 400, sellers: 300 } },
    ...extra,
  },
  relationships: { base_token: { data: { id: `solana_${base}`, type: "token" } }, quote_token: { data: { id: `solana_${quote}`, type: "token" } } },
});
const token = (address: string, symbol: string) => ({ id: `solana_${address}`, type: "token", attributes: { address, symbol, name: `${symbol} name`, image_url: "https://coin-images.coingecko.com/x.png", coingecko_coin_id: symbol.toLowerCase() } });

const reply = {
  data: [pool("P1", WIF, SOL), pool("P2", WIF, SOL), pool("P3", SOL, BONK), pool("P4", SOL, SOL)],
  included: [token(WIF, "WIF"), token(SOL, "SOL"), token(BONK, "BONK")],
};

describe("trending pools", () => {
  it("asks for both tokens over 24 hours", () => {
    expect(trendingPath(3)).toBe("/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=1h&page=3");
    expect(trendingPath(2, "24h")).toBe("/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=24h&page=2");
    expect(["5m", "1h", "6h", "24h"].every(isTrendingWindow)).toBe(true);
    expect(isTrendingWindow("12h")).toBe(false);
    expect(isTrendingWindow("1h&page=99")).toBe(false);
  });
  it("gives one card per token, in CoinGecko's order, never SOL or a stablecoin", () => {
    const cards = parseTrending(reply)!;
    expect(cards.map((c) => c.symbol)).toEqual(["WIF", "BONK"]);
    for (const c of cards) expect(NOT_A_CARD.has(c.mint)).toBe(false);
  });
  it("reads the base token's figures as CoinGecko sends them", () => {
    const wif = parseTrending(reply)![0]!;
    expect(wif).toMatchObject({ mint: WIF, priceUsd: "1.5", marketCapUsd: "1400000000", volume24hUsd: "9000000", change24hPct: 12.25, change1hPct: -0.5, buys24h: 1000, sells24h: 900 });
    expect(wif.pool.address).toBe("P1");
  });
  it("gives a quote-side token only its own price, not the base token's market cap or move", () => {
    const bonk = parseTrending(reply)![1]!;
    expect(bonk).toMatchObject({ mint: BONK, priceUsd: "140.2", marketCapUsd: null, fdvUsd: null, change24hPct: null });
  });
  it("skips tokens already seen on earlier pages", () => {
    const seen = new Set([WIF]);
    expect(parseTrending(reply, seen)!.map((c) => c.symbol)).toEqual(["BONK"]);
    expect(seen.has(BONK)).toBe(true);
  });
  it("keeps only https images and leaves missing figures null", () => {
    const r = { data: [pool("P9", BONK, SOL, { market_cap_usd: null, price_change_percentage: {} })], included: [{ ...token(BONK, "BONK"), attributes: { ...token(BONK, "BONK").attributes, image_url: "javascript:alert(1)" } }] };
    const c = parseTrending(r)![0]!;
    expect(c.imageUrl).toBeNull();
    expect(c.marketCapUsd).toBeNull();
    expect(c.change24hPct).toBeNull();
  });
  it("refuses an off-shape reply", () => {
    expect(parseTrending({ data: "nope" })).toBeUndefined();
  });
});
