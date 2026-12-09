import { describe, expect, it } from "vitest";
import { allowCgCall } from "./allowlist";
import { parsePicks, PICKS_PATH } from "./picks";

const pool = (name: string, base: string, volume: string) => ({
  id: `solana_${name}`,
  type: "pool",
  attributes: { name, base_token_price_usd: "1.5", reserve_in_usd: "200000", volume_usd: { h24: volume }, price_change_percentage: { h24: "-2.5" } },
  relationships: { base_token: { data: { id: base, type: "token" } } },
});
const token = (id: string, symbol: string, coin: string | null) => ({ id, type: "token", attributes: { address: id.replace("solana_", ""), symbol, name: symbol, coingecko_coin_id: coin, decimals: 6, image_url: null } });

// Shape from the live megafilter reply, 9 Dec 2026: no holder fields per pool or token.
const REPLY = {
  data: [pool("SOL / USDC", "solana_So11", "100"), pool("SOL / USDT", "solana_So11", "90"), pool("JUP / SOL", "solana_JUP1", "80"), pool("X / SOL", "solana_missing", "70")],
  included: [token("solana_So11", "SOL", "wrapped-solana"), token("solana_JUP1", "JUP", "jupiter-exchange-solana")],
};

describe("theme picks (megafilter)", () => {
  it("lists each base token once, in CoinGecko's order, skipping pools whose token wasn't included", () => {
    expect(parsePicks(REPLY, 5)).toEqual([
      { address: "So11", symbol: "SOL", name: "SOL", coinId: "wrapped-solana", priceUsd: "1.5", volume24hUsd: "100", change24hPct: -2.5 },
      { address: "JUP1", symbol: "JUP", name: "JUP", coinId: "jupiter-exchange-solana", priceUsd: "1.5", volume24hUsd: "80", change24hPct: -2.5 },
    ]);
    expect(parsePicks(REPLY, 1)).toHaveLength(1);
  });
  it("refuses an off-shape reply", () => {
    expect(parsePicks({ data: "x" }, 5)).toBeUndefined();
  });
  it("A07: the proxy allows exactly Sirri's filter and nothing looser", () => {
    const [path, query] = PICKS_PATH.split("?");
    const segments = (path ?? "").split("/").filter(Boolean);
    expect(allowCgCall(segments, new URLSearchParams(query)).ok).toBe(true);
    expect(allowCgCall(segments, new URLSearchParams((query ?? "").replace("holder_count_min=1000", "holder_count_min=1"))).ok).toBe(false);
    expect(allowCgCall(segments, new URLSearchParams((query ?? "").replace("networks=solana", "networks=eth"))).ok).toBe(false);
  });
});
