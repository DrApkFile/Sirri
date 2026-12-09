import { describe, expect, it } from "vitest";
import { parseHoldersChart, parseMarketChart, parseOhlcvCloses, trendOf } from "./charts";

// Trimmed from live Pro API replies, 9 Dec 2026 (SPYx candles newest first, as CoinGecko sends them).
const OHLCV = { data: { id: "x", type: "ohlcv_request_response", attributes: { ohlcv_list: [[1796774400, 728.34, 733.13, 721.89, 726.7, 83552.8], [1796688000, 727.16, 734.56, 722.3, 728.34, 299130.7]] } } };
const MARKET = { prices: [[1796688000000, 61.2], [1796774400000, 60.36]], market_caps: [], total_volumes: [] };
const HOLDERS = { data: { id: "x", type: "token_holders_snapshot", attributes: { token_holders_list: [["2026-11-14T00:00:00.000Z", 89608], ["2026-12-09T00:00:00.000Z", 86430]] } } };

describe("30-day series", () => {
  it("reads daily closes from token candles, oldest first", () => {
    expect(parseOhlcvCloses(OHLCV)).toEqual([{ atSec: 1796688000, value: 728.34 }, { atSec: 1796774400, value: 726.7 }]);
  });
  it("reads market_chart prices in seconds, oldest first", () => {
    expect(parseMarketChart(MARKET)).toEqual([{ atSec: 1796688000, value: 61.2 }, { atSec: 1796774400, value: 60.36 }]);
  });
  it("reads holder counts with their dates", () => {
    const points = parseHoldersChart(HOLDERS);
    expect(points?.map((p) => p.value)).toEqual([89608, 86430]);
    expect(trendOf(points)?.changePct).toBeCloseTo(-3.5466, 3);
  });
  it("reports an off-shape or too-short reply as missing, not as a flat line", () => {
    expect(parseOhlcvCloses({ data: { attributes: { ohlcv_list: [[1, 2, 3, 4, 5, 6]] } } })).toBeUndefined();
    expect(parseOhlcvCloses({ error: "not found" })).toBeUndefined();
    expect(parseMarketChart({ prices: [[1, "61"]] })).toBeUndefined();
    expect(parseHoldersChart({ data: { attributes: { token_holders_list: [["not a date", 1], ["also not", 2]] } } })).toBeUndefined();
    expect(trendOf(undefined)).toBeUndefined();
  });
  it("drops zero prices rather than charting them", () => {
    expect(parseMarketChart({ prices: [[1000, 0], [2000, 5], [3000, 6]] })).toEqual([{ atSec: 2, value: 5 }, { atSec: 3, value: 6 }]);
  });
});
