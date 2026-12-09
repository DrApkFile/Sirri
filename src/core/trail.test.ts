import { describe, expect, it } from "vitest";
import { biggestDrop, dollars, holdersAcross, HOUR, isMajor, price, removalsAround, sellerShare, timeline, TRAIL_LIMITS, when, type Candle, type Trade } from "./trail";

const T0 = Date.UTC(2026, 11, 7, 12) / 1000; // 7 Dec 12:00 UTC
const c = (h: number, open: number, high: number, low: number, close: number): Candle => ({ atSec: T0 + h * HOUR, open, high, low, close, volumeUsd: 1 });

// A token that peaks at 13:00, then falls hard over 14:00–15:00 and stays low.
const CANDLES: Candle[] = [c(0, 10, 11, 9, 10), c(1, 10, 20, 10, 18), c(2, 18, 18, 6, 6), c(3, 6, 6.5, 2, 2.5), c(4, 2.5, 3, 2.4, 2.8), c(30, 3, 30, 3, 3)];

describe("trail: the biggest drop", () => {
  it("finds the largest fall from a peak's high to a later low within the window, and its steepest hour", () => {
    const d = biggestDrop(CANDLES, TRAIL_LIMITS);
    expect(d).toMatchObject({ fromSec: T0 + HOUR, toSec: T0 + 4 * HOUR, fromPrice: 20, toPrice: 2, pct: 90 });
    expect(d?.steepest).toMatchObject({ atSec: T0 + 2 * HOUR, open: 18, close: 6 });
  });
  it("doesn't join a peak to a low outside the window (the 30-hour candle's high doesn't count)", () => {
    const d = biggestDrop([c(0, 10, 100, 10, 10), c(25, 10, 10, 1, 1)], TRAIL_LIMITS);
    expect(d).toBeUndefined();
  });
  it("is order-independent (CoinGecko lists candles newest first) and skips broken candles", () => {
    const shuffled = [...CANDLES].reverse().concat([{ ...c(5, 0, 0, 0, 0) }]);
    expect(biggestDrop(shuffled, TRAIL_LIMITS)?.pct).toBe(90);
  });
  it("calls a drop major only at or above the limit; nothing to compare is no drop", () => {
    expect(isMajor(biggestDrop(CANDLES, TRAIL_LIMITS), TRAIL_LIMITS)).toBe(true);
    expect(isMajor(biggestDrop([c(0, 10, 10, 9, 9.5), c(1, 9.5, 9.6, 8, 8)], TRAIL_LIMITS), TRAIL_LIMITS)).toBe(false); // 20%
    expect(biggestDrop([c(0, 1, 1, 1, 1)], TRAIL_LIMITS)).toBeUndefined();
  });
});

const trade = (from: string, kind: "buy" | "sell", usd: number): Trade => ({ atSec: T0 + 2 * HOUR, kind, from, volumeUsd: usd });

describe("trail: sellers, liquidity and holders", () => {
  it("adds up sales by wallet and names the biggest sellers with their share of sales", () => {
    const s = sellerShare([trade("A", "sell", 50), trade("B", "sell", 30), trade("A", "sell", 10), trade("C", "sell", 5), trade("D", "sell", 5), trade("E", "buy", 999)], 3);
    expect(s).toMatchObject({ sells: 5, sellers: 4, sellUsd: 100, topPct: 95 });
    expect(s?.top).toEqual([{ address: "A", usd: 60 }, { address: "B", usd: 30 }, { address: "C", usd: 5 }]);
    expect(sellerShare([trade("E", "buy", 1)], 3)).toBeUndefined();
  });
  it("keeps only removals from an hour before the drop to its end, biggest first", () => {
    const d = biggestDrop(CANDLES, TRAIL_LIMITS)!;
    const ev = (h: number, kind: "add" | "remove", usd: number) => ({ atSec: T0 + h * HOUR, kind, from: "W", volumeUsd: usd, tx: "x" });
    expect(removalsAround([ev(-5, "remove", 1), ev(0.5, "remove", 10), ev(2, "remove", 40), ev(2, "add", 99), ev(9, "remove", 7)], d).map((e) => e.volumeUsd)).toEqual([40, 10]);
  });
  it("reads holders at the start of the drop and a day after it, or says it is the latest point", () => {
    const d = biggestDrop(CANDLES, TRAIL_LIMITS)!;
    const pts = [{ atSec: T0, count: 1000 }, { atSec: T0 + 20 * HOUR, count: 900 }, { atSec: T0 + 28 * HOUR, count: 700 }];
    expect(holdersAcross(pts, d, T0 + 100 * HOUR)).toEqual({ fromSec: T0, from: 1000, toSec: T0 + 28 * HOUR, to: 700, fullDay: true });
    expect(holdersAcross(pts.slice(0, 2), d, T0 + 21 * HOUR)?.fullDay).toBe(false);
    expect(holdersAcross([{ atSec: T0 + 50 * HOUR, count: 1 }], d, T0 + 100 * HOUR)).toBeUndefined();
  });
});

describe("trail: the timeline in plain words", () => {
  const drop = biggestDrop(CANDLES, TRAIL_LIMITS)!;
  const W1 = "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51";
  const full = timeline(
    {
      drop,
      steepTrades: { trades: [trade(W1, "sell", 400), trade("8goHmhfheNKQaaCgtaLSMnmpuTut6ESsXow455ht6KSk", "sell", 100), trade("x", "sell", 100), trade("y", "sell", 400)], complete: false },
      liquidity: { kind: "events", poolName: "Poppy / SOL", events: [{ atSec: T0 + 2 * HOUR + 120, kind: "remove", from: W1, volumeUsd: 38593.2, tx: "t" }] },
      holders: [{ atSec: T0, count: 2190 }, { atSec: T0 + 28 * HOUR, count: 1518 }],
      nowSec: T0 + 100 * HOUR,
    },
    TRAIL_LIMITS,
  );
  it("says when the price fell, what left the pool, who sold most in the steepest hour and how holders moved", () => {
    const text = full.map((l) => l.text);
    expect(text[0]).toBe("Price fell 90% between 7 Dec 13:00 UTC and 7 Dec 16:00 UTC, from $20 to $2.");
    expect(text).toContain("$38,593 of liquidity was removed from the main pool (Poppy / SOL) at 7 Dec 14:02 UTC (a removal event, sent by AgmL…zN51).");
    expect(text.find((t) => t.startsWith("In that hour"))).toBe(
      "In that hour, the top 3 sellers (AgmL…zN51, y, 8goH…6KSk) made 90% of sales: $900 of $1,000, across 4 sales by 4 wallets (the first 4 trades CoinGecko returned; there were more).",
    );
    expect(text).toContain("Holders fell from 2,190 to 1,518 over the next day.");
  });
  it("lists addresses for links, in the order the line shortens them", () => {
    expect(full.find((l) => l.text.startsWith("In that hour"))?.addresses).toEqual([W1, "y", "8goHmhfheNKQaaCgtaLSMnmpuTut6ESsXow455ht6KSk"]);
  });
  it("shows — with the reason when data is missing or not tracked, never a number", () => {
    const sparse = timeline({ drop, steepTrades: undefined, liquidity: { kind: "unsupported" }, holders: undefined, nowSec: T0 + 100 * HOUR }, TRAIL_LIMITS).map((l) => l.text);
    expect(sparse).toContain("Liquidity events: — (CoinGecko tracks them only for PumpSwap and Meteora DAMM v2 pools, from May 2026).");
    expect(sparse).toContain("Sellers in the steepest hour: — (CoinGecko's trades didn't load).");
    expect(sparse).toContain("Holders around the drop: — (CoinGecko's holder chart doesn't cover it).");
  });
  it("never labels a wallet or guesses intent", () => {
    const words = full.map((l) => l.text).join(" ").toLowerCase();
    for (const banned of ["scam", "rug", "bad actor", "dump", "insider", "whale", "manipulat", "fraud", "suspicious", "intent"]) expect(words).not.toContain(banned);
  });
  it("formats times, prices and dollars plainly", () => {
    expect(when(T0)).toBe("7 Dec 12:00 UTC");
    expect(price(0.00015861769946655467)).toBe("$0.0001586");
    expect(price(129.14)).toBe("$129.1");
    expect(price(0)).toBe("—");
    expect(dollars(38593.23)).toBe("$38,593");
    expect(dollars(0.807)).toBe("$0.81");
  });
});
