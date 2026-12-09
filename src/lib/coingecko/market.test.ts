// CoinGecko onchain replies (trimmed from live Pro API answers for SPYx, 8 Dec 2026) become
// the facts the buy screen shows; anything off-shape is unknown, never a made-up number.
import { describe, expect, it } from "vitest";
import { decimalToMicro, liquidityLimit, parseHolders, parsePools, parseTokenInfo, parseTop10Pct } from "./market";

const SPYX = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const info = { data: { id: `solana_${SPYX}`, type: "token", attributes: { address: SPYX, symbol: "SPYx", mint_authority: null, freeze_authority: null, gt_score: 79.22077922077922, gt_verified: true } } };
const holders = {
  data: {
    attributes: {
      holders: [23.7022, 12.8039, 5.6151, 5.5975, 4.7997, 3.1, 2.9, 2.5, 2.2, 2.0, 1.0].map((p, i) => ({ rank: i + 1, address: `a${i}`, label: null, amount: "1", percentage: String(p), value: "1" })),
    },
  },
};
const pools = {
  data: [{ id: `solana_${SPYX}`, type: "token", attributes: { address: SPYX, symbol: "SPYx", price_usd: "727.2560061367", total_reserve_in_usd: "2569576.74261171454984395388" } }],
  included: [
    {
      id: "solana_6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
      type: "pool",
      attributes: {
        name: "SPYx / USDC",
        address: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
        base_token_price_usd: "727.2560061367384352198518714255620891237687",
        reserve_in_usd: "1933822.0956",
        transactions: {
          m5: { buys: 0, sells: 25, buyers: 0, sellers: 13, unique_traders: 13 },
          h1: { buys: 37, sells: 135, buyers: 14, sellers: 87, unique_traders: 94 },
          h24: { buys: 893, sells: 1431, buyers: 239, sellers: 522, unique_traders: 576 },
        },
      },
    },
  ],
};

describe("CoinGecko onchain market facts", () => {
  it("reads authorities and the trust score from token info", () => {
    expect(parseTokenInfo(info)).toEqual({ mintAuthority: null, freezeAuthority: null, gtScore: 79.22077922077922 });
    expect(parseTokenInfo({ data: { attributes: { ...info.data.attributes, developer_holding_percentage: "10.72" } } })?.developerHoldingPct).toBe("10.72");
    expect(parseTokenInfo({ data: { attributes: { ...info.data.attributes, developer_holding_percentage: null } } })?.developerHoldingPct).toBeNull();
  });
  it("adds up the 10 largest holders, and is unknown with fewer than 10", () => {
    expect(parseTop10Pct(holders)).toBeCloseTo(65.2184, 3);
    expect(parseTop10Pct({ data: { attributes: { holders: holders.data.attributes.holders.slice(0, 3) } } })).toBeUndefined();
  });
  it("reads the DEX price, the liquidity and the biggest pool's buys and sells", () => {
    expect(parsePools(pools, SPYX)).toEqual({
      priceUsd: "727.2560061367",
      totalReserveUsd: "2569576.74261171454984395388",
      topPool: {
        name: "SPYx / USDC",
        address: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
        priceUsd: "727.2560061367384352198518714255620891237687",
        reserveUsd: "1933822.0956",
        h1: { buys: 37, sells: 135 },
        h24: { buys: 893, sells: 1431, sellers: 522, buyers: 239 },
      },
    });
  });
  it("is unknown for another token's reply or a changed shape", () => {
    expect(parsePools(pools, "So11111111111111111111111111111111111111112")).toBeUndefined();
    expect(parsePools({ data: [{ attributes: { address: SPYX, price_usd: 727.25 } }] }, SPYX)).toBeUndefined();
    expect(parseTokenInfo({ data: { attributes: { gt_score: "high" } } })).toBeUndefined();
  });
});

describe("dealer size limit (D10)", () => {
  it("reads a USD decimal as micro-USD, rounding down", () => {
    expect(decimalToMicro("2569576.74261171454984395388")).toBe(2_569_576_742_611n);
    expect(decimalToMicro("5")).toBe(5_000_000n);
    expect(() => decimalToMicro("-1")).toThrow();
  });
  it("allows a quote up to the share of the pools' money, refuses above it", () => {
    // 1% of $2,569,576.742611 = $25,695.767426
    expect(liquidityLimit(25_695_767_426n, "2569576.74261171", 100)).toEqual({ ok: true });
    expect(liquidityLimit(25_695_767_427n, "2569576.74261171", 100)).toEqual({ ok: false, reason: "too_large", capMicro: 25_695_767_426n });
  });
  it("refuses when the liquidity is unknown", () => {
    expect(liquidityLimit(1n, undefined, 100)).toEqual({ ok: false, reason: "unknown" });
  });
});

describe("public holders (for /community)", () => {
  it("lists the biggest holders by rank, with their public value", () => {
    const h = parseHolders(holders, 3);
    expect(h).toEqual([
      { rank: 1, address: "a0", percentage: "23.7022", valueUsd: "1" },
      { rank: 2, address: "a1", percentage: "12.8039", valueUsd: "1" },
      { rank: 3, address: "a2", percentage: "5.6151", valueUsd: "1" },
    ]);
    expect(parseHolders({ data: {} }, 3)).toBeUndefined();
  });
});
