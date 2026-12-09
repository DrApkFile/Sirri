"use client";
// A token's trail, read in the browser through Sirri's CoinGecko proxy (/api/cg, allowlisted):
// token info, top holders, the token with its pools, 30 days of hourly candles, the holder chart
// and CoinGecko's top sellers; then, if there is a major drop, the trades in its steepest hour and
// the main pool's liquidity removals. Every piece that doesn't load stays undefined ("—").
import { biggestDrop, isMajor, timeline, TRAIL_LIMITS, HOUR, type Candle, type Drop, type LiquidityEvent, type TimelineLine, type Trade } from "@/core/trail";
import { apiFetch } from "@/lib/club/apiFetch";
import { holdersPath, infoPath, parseHolders, parsePools, poolsPath, POOLS_QUERY, type Holder, type PoolFacts } from "@/lib/coingecko/market";
import { holdersChartPath, parseHoldersChart, type ChartPoint } from "@/lib/coingecko/charts";
import {
  holderPoints,
  hourlyOhlcvPath,
  isUntrackedPool,
  liquidityEventsPath,
  MAX_EVENT_PAGES,
  MAX_TRADE_PAGES,
  parseCandles,
  parseLiquidityEvents,
  parseTopSellers,
  parseTrades,
  parseTrailInfo,
  topSellersPath,
  tradesRangePath,
  type TopSeller,
  type TrailInfo,
} from "@/lib/coingecko/trail";

export interface Trail {
  readonly info: TrailInfo | undefined;
  readonly holders: readonly Holder[] | undefined;
  readonly pools: PoolFacts | undefined;
  readonly candles: readonly Candle[] | undefined;
  readonly holderChart: readonly ChartPoint[] | undefined;
  readonly topSellers: readonly TopSeller[] | undefined;
  /** The biggest drop within the window, major or not; undefined without candles. */
  readonly drop: Drop | undefined;
  readonly major: boolean;
  /** Only for a major drop. */
  readonly timeline: readonly TimelineLine[] | undefined;
  readonly readAtSec: number;
}

async function read(path: string): Promise<{ status: number; json: unknown } | undefined> {
  try {
    const res = await apiFetch(`/api/cg${path}`, { method: "GET" }, []);
    return { status: res.status, json: (await res.json()) as unknown };
  } catch {
    return undefined; // network error or not JSON: what it would give stays unknown
  }
}
const ok = (r: { status: number; json: unknown } | undefined) => (r?.status === 200 ? r.json : undefined);

async function tradesIn(mint: string, fromSec: number, toSec: number): Promise<{ trades: Trade[]; complete: boolean } | undefined> {
  const trades: Trade[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_TRADE_PAGES; page++) {
    const parsed = parseTrades(ok(await read(tradesRangePath(mint, fromSec, toSec, cursor))));
    if (parsed === undefined) return page === 0 ? undefined : { trades, complete: false };
    trades.push(...parsed.trades);
    cursor = parsed.nextCursor;
    if (cursor === undefined) return { trades, complete: true };
  }
  return { trades, complete: false };
}

type Liquidity = { kind: "events"; events: LiquidityEvent[]; poolName: string } | { kind: "unsupported" } | undefined;

async function removalsSince(pool: { address: string; name: string }, sinceSec: number): Promise<Liquidity> {
  const events: LiquidityEvent[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_EVENT_PAGES; page++) {
    const r = await read(liquidityEventsPath(pool.address, cursor));
    if (r !== undefined && isUntrackedPool(r.status, r.json)) return { kind: "unsupported" };
    const parsed = parseLiquidityEvents(ok(r));
    if (parsed === undefined) return page === 0 ? undefined : { kind: "events", events, poolName: pool.name };
    events.push(...parsed.events);
    cursor = parsed.nextCursor;
    // Newest first: stop once a page reaches back past the window.
    if (cursor === undefined || parsed.events.some((e) => e.atSec < sinceSec)) break;
  }
  return { kind: "events", events, poolName: pool.name };
}

export async function loadTrail(mint: string): Promise<Trail> {
  const [info, holders, pools, ohlcv, chart, sellers] = await Promise.all([
    read(infoPath(mint)),
    read(holdersPath(mint)),
    read(`${poolsPath(mint)}?${POOLS_QUERY}`),
    read(hourlyOhlcvPath(mint)),
    read(holdersChartPath(mint)),
    read(topSellersPath(mint)),
  ]);
  const candles = parseCandles(ok(ohlcv));
  const holderChart = parseHoldersChart(ok(chart));
  const poolFacts = parsePools(ok(pools), mint);
  const drop = candles === undefined ? undefined : biggestDrop(candles, TRAIL_LIMITS);
  const major = isMajor(drop, TRAIL_LIMITS);
  const nowSec = Math.floor(Date.now() / 1000);
  let lines: TimelineLine[] | undefined;
  if (major && drop !== undefined) {
    const main = poolFacts?.topPool;
    const [steepTrades, liquidity] = await Promise.all([
      tradesIn(mint, drop.steepest.atSec, drop.steepest.atSec + HOUR - 1),
      main === undefined ? Promise.resolve(undefined) : removalsSince(main, drop.fromSec - HOUR),
    ]);
    lines = timeline({ drop, steepTrades, liquidity, holders: holderPoints(holderChart), nowSec }, TRAIL_LIMITS);
  }
  return {
    info: parseTrailInfo(ok(info)),
    holders: parseHolders(ok(holders), 10),
    pools: poolFacts,
    candles,
    holderChart,
    topSellers: parseTopSellers(ok(sellers)),
    drop,
    major,
    timeline: lines,
    readAtSec: nowSec,
  };
}
