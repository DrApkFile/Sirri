// Pure parsing of CoinGecko's onchain data for a token's trail: hourly candles, trades in a time
// range, a pool's liquidity events, top traders, and the token info's holder figures. Paths and
// shapes checked against CoinGecko's docs (docs.coingecko.com/reference: token-ohlcv-token-address,
// token-trades-contract-address-range, pool-liquidity-events-contract-address,
// top-token-traders-token-address, token-info-contract-address, token-holders-chart-token-address;
// all Analyst plan and above, ours is Pro) and live Pro replies on 9 Dec 2026. Anything off-shape
// is undefined and shows as "—".
import { z } from "zod";
import type { Candle, HolderPoint, LiquidityEvent, Trade } from "@/core/trail";

/** 30 days of hourly candles (CoinGecko allows up to 1,000 per call). */
export const TRAIL_HOURS = 720;
export const TRADES_PER_PAGE = 300;
/** At most this many pages of trades (300 each) for one hour. */
export const MAX_TRADE_PAGES = 5;
export const EVENTS_PER_PAGE = 50;
export const MAX_EVENT_PAGES = 4;

export const hourlyOhlcvPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/ohlcv/hour?limit=${TRAIL_HOURS}&currency=usd`;
export const tradesRangePath = (mint: string, fromSec: number, toSec: number, cursor?: string) =>
  `/onchain/networks/solana/tokens/${mint}/trades/range?${new URLSearchParams({ from: String(fromSec), to: String(toSec), per_page: String(TRADES_PER_PAGE), ...(cursor === undefined ? {} : { cursor }) }).toString()}`;
export const liquidityEventsPath = (pool: string, cursor?: string) =>
  `/onchain/networks/solana/pools/${pool}/liquidity_events?${new URLSearchParams({ kind: "remove", per_page: String(EVENTS_PER_PAGE), ...(cursor === undefined ? {} : { cursor }) }).toString()}`;
export const topSellersPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/top_traders?traders=10&sort=total_sell_usd_desc`;

const Num = z.number().finite();
const Decimal = z.string().regex(/^-?\d+(\.\d+)?(e-?\d+)?$/i);
const Cursor = z.string().nullable().optional();

const OhlcvReply = z.object({ data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.array(Num).min(6)) }) }) });

/** Hourly candles, oldest first. Each is [start (s), open, high, low, close, volume]. */
export function parseCandles(json: unknown): Candle[] | undefined {
  const p = OhlcvReply.safeParse(json);
  if (!p.success) return undefined;
  return p.data.data.attributes.ohlcv_list
    .map(([atSec, open, high, low, close, volumeUsd]) => ({ atSec: atSec!, open: open!, high: high!, low: low!, close: close!, volumeUsd: volumeUsd! }))
    .sort((a, b) => a.atSec - b.atSec);
}

const TradesReply = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        block_timestamp: z.string(),
        kind: z.enum(["buy", "sell"]),
        tx_from_address: z.string(),
        volume_in_usd: Decimal,
      }),
    }),
  ),
  meta: z.object({ next_cursor: Cursor }).optional(),
});

export function parseTrades(json: unknown): { trades: Trade[]; nextCursor: string | undefined } | undefined {
  const p = TradesReply.safeParse(json);
  if (!p.success) return undefined;
  const trades: Trade[] = [];
  for (const d of p.data.data) {
    const ms = Date.parse(d.attributes.block_timestamp);
    if (Number.isNaN(ms)) return undefined;
    trades.push({ atSec: Math.floor(ms / 1000), kind: d.attributes.kind, from: d.attributes.tx_from_address, volumeUsd: Number(d.attributes.volume_in_usd) });
  }
  return { trades, nextCursor: p.data.meta?.next_cursor ?? undefined };
}

const EventsReply = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        tx_hash: z.string(),
        tx_from_address: z.string(),
        block_timestamp: z.string(),
        kind: z.enum(["add", "remove"]),
        volume_in_usd: Decimal.nullable().optional(),
      }),
    }),
  ),
  meta: z.object({ next_cursor: Cursor }).optional(),
});

/** Liquidity events, newest first as CoinGecko lists them. An event without a USD volume is dropped. */
export function parseLiquidityEvents(json: unknown): { events: LiquidityEvent[]; nextCursor: string | undefined } | undefined {
  const p = EventsReply.safeParse(json);
  if (!p.success) return undefined;
  const events: LiquidityEvent[] = [];
  for (const d of p.data.data) {
    const a = d.attributes;
    const ms = Date.parse(a.block_timestamp);
    if (Number.isNaN(ms)) return undefined;
    if (a.volume_in_usd === null || a.volume_in_usd === undefined) continue;
    events.push({ atSec: Math.floor(ms / 1000), kind: a.kind, from: a.tx_from_address, volumeUsd: Number(a.volume_in_usd), tx: a.tx_hash });
  }
  return { events, nextCursor: p.data.meta?.next_cursor ?? undefined };
}

/** CoinGecko answers 400 with this text for a pool on an exchange it doesn't track events for. */
export function isUntrackedPool(status: number, json: unknown): boolean {
  const msg = (json as { status?: { error_message?: unknown } } | null)?.status?.error_message;
  return status === 400 && typeof msg === "string" && /not tracked/i.test(msg);
}

const TradersReply = z.object({
  data: z.object({
    attributes: z.object({
      traders: z.array(
        z.object({
          address: z.string(),
          total_buy_usd: Decimal.nullable().optional(),
          total_sell_usd: Decimal.nullable().optional(),
          total_sell_count: z.number().int().nullable().optional(),
        }),
      ),
    }),
  }),
});

export interface TopSeller {
  readonly address: string;
  readonly soldUsd: number | undefined;
  readonly boughtUsd: number | undefined;
  readonly sells: number | undefined;
}

/** CoinGecko's top traders by USD sold (all time). Names and labels are ignored: addresses only. */
export function parseTopSellers(json: unknown): TopSeller[] | undefined {
  const p = TradersReply.safeParse(json);
  if (!p.success) return undefined;
  const n = (v: string | null | undefined) => (v === null || v === undefined ? undefined : Number(v));
  return p.data.data.attributes.traders.map((t) => ({ address: t.address, soldUsd: n(t.total_sell_usd), boughtUsd: n(t.total_buy_usd), sells: t.total_sell_count ?? undefined }));
}

const AuthorityValue = z.string().nullable().optional();
const InfoHolders = z.object({
  data: z.object({
    attributes: z.object({
      mint_authority: AuthorityValue,
      freeze_authority: AuthorityValue,
      developer_address: z.string().nullable().optional(),
      developer_holding_percentage: Decimal.nullable().optional(),
      holders: z.object({ count: z.number().int().nonnegative().nullable().optional(), distribution_percentage: z.record(z.string(), Decimal).nullable().optional() }).nullable().optional(),
    }),
  }),
});

/** CoinGecko's token info answers "yes" or "no" for each authority; null or anything else is not known. */
export type Authority = "yes" | "no" | "unknown";
const authorityOf = (v: string | null | undefined): Authority => (v === "yes" ? "yes" : v === "no" ? "no" : "unknown");

export interface TrailInfo {
  readonly mintAuthority: Authority;
  readonly freezeAuthority: Authority;
  readonly developerAddress: string | undefined;
  /** 0–100; undefined when CoinGecko names no developer or gives no figure. */
  readonly developerHoldingPct: number | undefined;
  readonly holders: number | undefined;
  /** Share of the supply the 10 largest holders own, 0–100, from the info's distribution. */
  readonly top10Pct: number | undefined;
}

export function parseTrailInfo(json: unknown): TrailInfo | undefined {
  const p = InfoHolders.safeParse(json);
  if (!p.success) return undefined;
  const a = p.data.data.attributes;
  const top10 = a.holders?.distribution_percentage?.top_10;
  return {
    mintAuthority: authorityOf(a.mint_authority),
    freezeAuthority: authorityOf(a.freeze_authority),
    developerAddress: a.developer_address ?? undefined,
    developerHoldingPct: a.developer_holding_percentage === null || a.developer_holding_percentage === undefined ? undefined : Number(a.developer_holding_percentage),
    holders: a.holders?.count ?? undefined,
    top10Pct: top10 === undefined ? undefined : Number(top10),
  };
}

/** Holder counts as points for the trail (holders_chart reply already parsed by charts.ts). */
export const holderPoints = (points: readonly { atSec: number; value: number }[] | undefined): HolderPoint[] | undefined =>
  points?.map((p) => ({ atSec: p.atSec, count: p.value }));

const Identity = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: z.string().nullable().optional(),
      symbol: z.string().nullable().optional(),
      decimals: z.number().int().min(0).max(18).nullable().optional(),
      coingecko_coin_id: z.string().nullable().optional(),
    }),
  }),
});

export interface TokenIdentity {
  readonly name: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly coingeckoId: string | null;
}

/** Name, symbol and decimals from the token info reply; undefined unless all three are there and it is about `mint`. */
export function parseTokenIdentity(json: unknown, mint: string): TokenIdentity | undefined {
  const p = Identity.safeParse(json);
  if (!p.success) return undefined;
  const a = p.data.data.attributes;
  if (a.address !== mint || a.decimals === null || a.decimals === undefined) return undefined;
  const name = a.name ?? "";
  const symbol = a.symbol ?? "";
  if (name === "" && symbol === "") return undefined;
  return { name, symbol, decimals: a.decimals, coingeckoId: a.coingecko_coin_id ?? null };
}
