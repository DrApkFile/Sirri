// Pure parsing of CoinGecko's 30-day series: a token's daily candles (onchain token OHLCV), a
// coin's daily prices (/coins/{id}/market_chart) and a token's holder count over time
// (holders_chart). Shapes checked against CoinGecko's docs and live Pro API replies for SPYx
// and SOL on 9 Dec 2026. These numbers are for charts only: they never value the club.
// Anything off-shape is undefined and shows as "—".
import { z } from "zod";

export const CHART_DAYS = 30;
export const ohlcvPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/ohlcv/day?limit=${CHART_DAYS + 1}&currency=usd`;
export const marketChartPath = (coinId: string) => `/coins/${coinId}/market_chart?vs_currency=usd&days=${CHART_DAYS}&interval=daily`;
export const holdersChartPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/holders_chart?days=${CHART_DAYS}`;

export interface ChartPoint {
  /** Unix seconds. */
  readonly atSec: number;
  readonly value: number;
}

const Finite = z.number().finite();
const OhlcvReply = z.object({ data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.array(Finite).min(5)) }) }) });
const MarketChartReply = z.object({ prices: z.array(z.tuple([Finite, Finite])) });
const HoldersChartReply = z.object({ data: z.object({ attributes: z.object({ token_holders_list: z.array(z.tuple([z.string(), z.number().int().nonnegative()])) }) }) });

const oldestFirst = (points: ChartPoint[]): ChartPoint[] => points.sort((a, b) => a.atSec - b.atSec);

function usable(points: ChartPoint[]): ChartPoint[] | undefined {
  const sorted = oldestFirst(points.filter((p) => p.atSec > 0 && p.value > 0));
  return sorted.length >= 2 ? sorted : undefined;
}

/** Daily closing prices in USD, oldest first. Candles are [time (s), open, high, low, close, volume]. */
export function parseOhlcvCloses(json: unknown): ChartPoint[] | undefined {
  const p = OhlcvReply.safeParse(json);
  if (!p.success) return undefined;
  return usable(p.data.data.attributes.ohlcv_list.flatMap((c) => (c[0] === undefined || c[4] === undefined ? [] : [{ atSec: c[0], value: c[4] }])));
}

/** Daily prices in USD, oldest first. market_chart gives [time (ms), price]. */
export function parseMarketChart(json: unknown): ChartPoint[] | undefined {
  const p = MarketChartReply.safeParse(json);
  if (!p.success) return undefined;
  return usable(p.data.prices.map(([ms, price]) => ({ atSec: Math.floor(ms / 1000), value: price })));
}

/** Holder counts, oldest first. */
export function parseHoldersChart(json: unknown): ChartPoint[] | undefined {
  const p = HoldersChartReply.safeParse(json);
  if (!p.success) return undefined;
  const points = p.data.data.attributes.token_holders_list.flatMap(([at, count]) => {
    const ms = Date.parse(at);
    return Number.isNaN(ms) ? [] : [{ atSec: Math.floor(ms / 1000), value: count }];
  });
  return usable(points);
}

export interface Trend {
  readonly first: ChartPoint;
  readonly last: ChartPoint;
  /** (last − first) / first, in percent. */
  readonly changePct: number;
}

/** First against last point; undefined without two usable points. */
export function trendOf(points: readonly ChartPoint[] | undefined): Trend | undefined {
  const first = points?.[0];
  const last = points?.[points.length - 1];
  if (first === undefined || last === undefined || first === last || first.value <= 0) return undefined;
  return { first, last, changePct: ((last.value - first.value) / first.value) * 100 };
}
