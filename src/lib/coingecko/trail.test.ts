import { describe, expect, it } from "vitest";
import { hourlyOhlcvPath, isUntrackedPool, liquidityEventsPath, parseCandles, parseLiquidityEvents, parseTokenIdentity, parseTopSellers, parseTrades, parseTrailInfo, topSellersPath, tradesRangePath } from "./trail";
import { allowCgCall } from "./allowlist";

const MINT = "6SjiDj8z9BrMdUCiYAYbJ4pqGM2ofpgWpKd8fuTG1qu8";
const POOL = "GR2Fb1RPzX6xqwFEx1TF3hNAuckDhxvG21Vqf2yNz5JL";
// Shapes as CoinGecko's Pro API answered for this token on 9 Dec 2026 (trimmed).
const OHLCV = { data: { attributes: { ohlcv_list: [[1796814000, 0.000063, 0.0000706, 0.0000605, 0.0000698, 2190.05], [1796655600, 0.0000226, 0.0001586, 0.0000162, 0.000110, 471536.5]] } } };
const TRADES = {
  data: [
    { id: "x", attributes: { pool_address: POOL, block_timestamp: "2026-12-07T16:00:00Z", tx_hash: "4rCt", tx_from_address: "EvYDqxm2mEv7rt6SE5SPJwY1mEje56XPuLH1tDRLBbhs", kind: "buy", volume_in_usd: "40.6012326903046356066054532204", is_anomalous: false } },
    { id: "y", attributes: { pool_address: POOL, block_timestamp: "2026-12-07T15:59:21Z", tx_hash: "48w4", tx_from_address: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", kind: "sell", volume_in_usd: "12.5", is_anomalous: false } },
  ],
  meta: { next_cursor: "eyJidCI6IjIwMjYtMTItMDdUMTU6NTk6MjEuMDAwMDAwMDAwWiJ9" },
};
const EVENTS = {
  data: [
    { id: "e", type: "liquidity_event", attributes: { block_number: 479085754, tx_hash: "61kb", tx_from_address: "8goHmhfheNKQaaCgtaLSMnmpuTut6ESsXow455ht6KSk", block_timestamp: "2026-12-08T18:02:51Z", kind: "remove", base_token_amount: "4065.18", quote_token_amount: "0.0064", volume_in_usd: "0.80707098633323847355956386611928" } },
  ],
  meta: { next_cursor: null },
};
const TRADERS = { data: { id: `solana_${MINT}`, type: "top_trader", attributes: { traders: [{ address: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", name: "a label", label: "a label", total_buy_usd: "105007.80257927026171565740282", total_sell_usd: "125483.65317544485111004223221", total_sell_count: 2127 }] } } };

describe("trail: CoinGecko replies", () => {
  it("reads hourly candles oldest first", () => {
    expect(parseCandles(OHLCV)?.map((c) => c.atSec)).toEqual([1796655600, 1796814000]);
    expect(parseCandles({ data: { attributes: { ohlcv_list: [[1, 2]] } } })).toBeUndefined();
  });
  it("reads trades in a range with the wallet that sent each, and the next page's cursor", () => {
    const t = parseTrades(TRADES);
    expect(t?.trades[1]).toEqual({ atSec: Date.UTC(2026, 11, 7, 15, 59, 21) / 1000, kind: "sell", from: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", volumeUsd: 12.5 });
    expect(t?.nextCursor).toBe(TRADES.meta.next_cursor);
    expect(parseTrades({ data: [{ attributes: { kind: "swap" } }] })).toBeUndefined();
  });
  it("reads liquidity events and knows a pool CoinGecko doesn't track", () => {
    expect(parseLiquidityEvents(EVENTS)).toEqual({ events: [{ atSec: Date.UTC(2026, 11, 8, 18, 2, 51) / 1000, kind: "remove", from: "8goHmhfheNKQaaCgtaLSMnmpuTut6ESsXow455ht6KSk", volumeUsd: 0.80707098633323847, tx: "61kb" }], nextCursor: undefined });
    expect(isUntrackedPool(400, { status: { error_code: 400, error_message: "Liquidity events are not tracked for this network or DEX." } })).toBe(true);
    expect(isUntrackedPool(400, { status: { error_message: "bad cursor" } })).toBe(false);
  });
  it("reads top sellers as addresses and amounts only, never CoinGecko's name or label", () => {
    const s = parseTopSellers(TRADERS);
    expect(s?.[0]).toEqual({ address: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", soldUsd: Number("125483.65317544485111004223221"), boughtUsd: Number("105007.80257927026171565740282"), sells: 2127 });
    expect(JSON.stringify(s)).not.toContain("label");
  });
  it("reads authorities as yes / no / unknown (null is not known, not 'none')", () => {
    const info = (mint: unknown, freeze: unknown) => ({ data: { attributes: { mint_authority: mint, freeze_authority: freeze, holders: { count: 1682, distribution_percentage: { top_10: "37.3037", rest: "50" } }, developer_address: null, developer_holding_percentage: null } } });
    expect(parseTrailInfo(info("no", "no"))).toEqual({ mintAuthority: "no", freezeAuthority: "no", developerAddress: undefined, developerHoldingPct: undefined, holders: 1682, top10Pct: 37.3037 });
    expect(parseTrailInfo(info("yes", null))).toMatchObject({ mintAuthority: "yes", freezeAuthority: "unknown" });
  });
  it("builds only paths the CoinGecko allowlist accepts", () => {
    const ok = (path: string) => {
      const u = new URL(`https://x${path}`);
      return allowCgCall(u.pathname.split("/").filter(Boolean), u.searchParams).ok;
    };
    expect(ok(hourlyOhlcvPath(MINT))).toBe(true);
    expect(ok(tradesRangePath(MINT, 1796655600, 1796659200))).toBe(true);
    expect(ok(tradesRangePath(MINT, 1796655600, 1796659200, TRADES.meta.next_cursor))).toBe(true);
    expect(ok(liquidityEventsPath(POOL))).toBe(true);
    expect(ok(liquidityEventsPath(POOL, "eyJhIjoxfQ=="))).toBe(true);
    expect(ok(topSellersPath(MINT))).toBe(true);
    expect(ok(`/onchain/networks/solana/tokens/${MINT}/trades/range?from=1&to=2&per_page=1000`)).toBe(false);
    expect(ok(`/onchain/networks/solana/tokens/${MINT}/top_traders?traders=max&include_address_label=true`)).toBe(false);
  });
  it("reads a token's name, symbol, decimals and coin id, and refuses a reply about another token or without decimals", () => {
    const reply = (attrs: Record<string, unknown>) => ({ data: { attributes: { address: MINT, ...attrs } } });
    expect(parseTokenIdentity(reply({ name: "Justice For Poppy", symbol: "Poppy", decimals: 6, coingecko_coin_id: "justice-for-poppy" }), MINT)).toEqual({ name: "Justice For Poppy", symbol: "Poppy", decimals: 6, coingeckoId: "justice-for-poppy" });
    expect(parseTokenIdentity(reply({ name: "X", symbol: "X", decimals: 6, coingecko_coin_id: null }), MINT)?.coingeckoId).toBeNull();
    expect(parseTokenIdentity(reply({ name: "X", symbol: "X", decimals: null }), MINT)).toBeUndefined();
    expect(parseTokenIdentity({ data: { attributes: { address: "Other", name: "X", symbol: "X", decimals: 6 } } }, MINT)).toBeUndefined();
  });
});
