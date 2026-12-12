// Pure parsing of CoinGecko's "Trending Pools by Network" for Solana
// (GET /onchain/networks/solana/trending_pools; docs.coingecko.com/reference/trending-pools-network:
// include = base_token, quote_token; page; duration 5m/1h/6h/24h; 20 pools a page; past 10
// pages needs the Analyst plan, which Sirri's key is on). One card per token: a token trending in
// several pools appears once, in its first (most trending) pool. SOL and the dollar stablecoins
// are the other side of most pools, so they're never a card; when one is the pool's base token,
// the quote token is the card. Anything off-shape is skipped, never filled in.
import { z } from "zod";

export const TRENDING_PAGES = 10;
/** The windows CoinGecko ranks trending pools over; the member picks one at the top of Research. */
export const TRENDING_WINDOWS = ["5m", "1h", "6h", "24h"] as const;
export type TrendingWindow = (typeof TRENDING_WINDOWS)[number];
export const DEFAULT_WINDOW: TrendingWindow = "1h";
export const isTrendingWindow = (w: unknown): w is TrendingWindow => typeof w === "string" && (TRENDING_WINDOWS as readonly string[]).includes(w);
export const trendingPath = (page: number, window: TrendingWindow = DEFAULT_WINDOW) =>
  `/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=${window}&page=${page}`;

/** Wrapped SOL, USDC, USDT: the money side of a pool, not something to research. */
export const NOT_A_CARD: ReadonlySet<string> = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

const Decimal = z.string().regex(/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/);
const Ref = z.object({ data: z.object({ id: z.string() }).nullable().optional() }).optional();
const Window = z.object({ buys: z.number().int().nonnegative(), sells: z.number().int().nonnegative() }).partial();

const Reply = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        name: z.string(),
        address: z.string(),
        base_token_price_usd: Decimal.nullable().optional(),
        quote_token_price_usd: Decimal.nullable().optional(),
        fdv_usd: Decimal.nullable().optional(),
        market_cap_usd: Decimal.nullable().optional(),
        reserve_in_usd: Decimal.nullable().optional(),
        pool_created_at: z.string().nullable().optional(),
        volume_usd: z.object({ h24: Decimal.nullable().optional() }).partial().optional(),
        price_change_percentage: z.object({ h1: Decimal.nullable().optional(), h24: Decimal.nullable().optional() }).partial().optional(),
        transactions: z.object({ h24: Window.optional() }).partial().optional(),
      }),
      relationships: z.object({ base_token: Ref, quote_token: Ref }),
    }),
  ),
  included: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        attributes: z.object({ address: z.string(), symbol: z.string().nullable().optional(), name: z.string().nullable().optional(), image_url: z.string().nullable().optional(), coingecko_coin_id: z.string().nullable().optional() }),
      }),
    )
    .optional(),
});

export interface TrendingToken {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  /** CoinGecko's https image, or null. */
  readonly imageUrl: string | null;
  readonly coinId: string | null;
  /** The pool it trends in. */
  readonly pool: { readonly address: string; readonly name: string; readonly createdAt: string | null };
  /** Decimal text in USD, as CoinGecko gives them; null when it gives none. Only the base side's figures are the token's. */
  readonly priceUsd: string | null;
  readonly marketCapUsd: string | null;
  readonly fdvUsd: string | null;
  readonly volume24hUsd: string | null;
  readonly poolReserveUsd: string | null;
  readonly change24hPct: number | null;
  readonly change1hPct: number | null;
  readonly buys24h: number | null;
  readonly sells24h: number | null;
}

const num = (t: string | null | undefined): number | null => {
  if (t === null || t === undefined) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

const httpsOrNull = (u: string | null | undefined): string | null => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);

/** Trending tokens on one page, most trending first, each token once (also across `seen`, which it adds to). */
export function parseTrending(json: unknown, seen: Set<string> = new Set()): TrendingToken[] | undefined {
  const p = Reply.safeParse(json);
  if (!p.success) return undefined;
  const tokens = new Map((p.data.included ?? []).filter((i) => i.type === "token").map((i) => [i.id, i.attributes]));
  const out: TrendingToken[] = [];
  for (const pool of p.data.data) {
    const base = tokens.get(pool.relationships.base_token?.data?.id ?? "");
    const quote = tokens.get(pool.relationships.quote_token?.data?.id ?? "");
    const baseIsCard = base !== undefined && !NOT_A_CARD.has(base.address);
    const token = baseIsCard ? base : quote !== undefined && !NOT_A_CARD.has(quote.address) ? quote : undefined;
    if (token === undefined || seen.has(token.address)) continue;
    seen.add(token.address);
    const a = pool.attributes;
    // A pool's market cap, FDV and price change are about its base token; for a quote-side card only its price is known.
    const sideIsBase = token === base;
    out.push({
      mint: token.address,
      symbol: token.symbol ?? "",
      name: token.name ?? token.symbol ?? "",
      imageUrl: httpsOrNull(token.image_url),
      coinId: token.coingecko_coin_id ?? null,
      pool: { address: a.address, name: a.name, createdAt: a.pool_created_at ?? null },
      priceUsd: (sideIsBase ? a.base_token_price_usd : a.quote_token_price_usd) ?? null,
      marketCapUsd: sideIsBase ? (a.market_cap_usd ?? null) : null,
      fdvUsd: sideIsBase ? (a.fdv_usd ?? null) : null,
      volume24hUsd: a.volume_usd?.h24 ?? null,
      poolReserveUsd: a.reserve_in_usd ?? null,
      change24hPct: sideIsBase ? num(a.price_change_percentage?.h24) : null,
      change1hPct: sideIsBase ? num(a.price_change_percentage?.h1) : null,
      buys24h: a.transactions?.h24?.buys ?? null,
      sells24h: a.transactions?.h24?.sells ?? null,
    });
  }
  return out;
}
