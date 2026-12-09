// Pure parsing of CoinGecko's onchain token data for the "Before you vote" check and the
// dealer's size limit: token info (authorities, GeckoTerminal score), top holders, and the
// token with its top pools (DEX price, liquidity, recent buys and sells). Shapes checked
// against live Pro API replies for SPYx on 8 Dec 2026 (developer holding: 9 Dec). Anything missing stays undefined:
// shown as "—" or "unknown", never as a number we made up.
import { z } from "zod";

export const infoPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/info`;
export const holdersPath = (mint: string) => `/onchain/networks/solana/tokens/${mint}/top_holders`;
export const poolsPath = (mint: string) => `/onchain/networks/solana/tokens/multi/${mint}`;
export const POOLS_QUERY = "include=top_pools";

const Decimal = z.string().regex(/^\d+(\.\d+)?$/);
const Count = z.number().int().nonnegative();

const InfoReply = z.object({
  data: z.object({
    attributes: z.object({
      mint_authority: z.string().nullable().optional(),
      freeze_authority: z.string().nullable().optional(),
      gt_score: z.number().nullable().optional(),
      developer_holding_percentage: Decimal.nullable().optional(),
    }),
  }),
});

const HoldersReply = z.object({
  data: z.object({ attributes: z.object({ holders: z.array(z.object({ rank: z.number().int(), percentage: Decimal })) }) }),
});

const Window = z.object({ buys: Count, sells: Count, buyers: Count.optional(), sellers: Count.optional() });
const PoolsReply = z.object({
  data: z.array(z.object({ attributes: z.object({ address: z.string(), price_usd: Decimal.nullable().optional(), total_reserve_in_usd: Decimal.nullable().optional() }) })),
  included: z
    .array(
      z.object({
        type: z.string().optional(),
        attributes: z.object({
          name: z.string(),
          address: z.string(),
          base_token_price_usd: Decimal.nullable().optional(),
          reserve_in_usd: Decimal.nullable().optional(),
          transactions: z.object({ h1: Window, h24: Window }).optional(),
        }),
      }),
    )
    .optional(),
});

export interface TokenInfo {
  readonly mintAuthority: string | null | undefined;
  readonly freezeAuthority: string | null | undefined;
  readonly gtScore: number | null | undefined;
  /** Share of the supply CoinGecko attributes to the token's developer, 0–100 as text; null when it names none. */
  readonly developerHoldingPct: string | null | undefined;
}

export interface TopPool {
  readonly name: string;
  readonly address: string;
  readonly priceUsd: string | undefined;
  readonly reserveUsd: string | undefined;
  readonly h1: { readonly buys: number; readonly sells: number } | undefined;
  readonly h24: { readonly buys: number; readonly sells: number; readonly sellers: number | undefined; readonly buyers: number | undefined } | undefined;
}

export interface PoolFacts {
  /** CoinGecko's onchain price for the token across its pools. */
  readonly priceUsd: string | undefined;
  /** Money in all of the token's pools, in USD. */
  readonly totalReserveUsd: string | undefined;
  /** Its biggest pool (CoinGecko lists them biggest first). */
  readonly topPool: TopPool | undefined;
}

export function parseTokenInfo(json: unknown): TokenInfo | undefined {
  const p = InfoReply.safeParse(json);
  if (!p.success) return undefined;
  const a = p.data.data.attributes;
  return { mintAuthority: a.mint_authority, freezeAuthority: a.freeze_authority, gtScore: a.gt_score, developerHoldingPct: a.developer_holding_percentage };
}

/** Share of the supply the 10 largest holders own, 0–100; undefined if fewer than 10 are listed or the reply is off. */
const HolderRows = z.object({
  data: z.object({
    attributes: z.object({ holders: z.array(z.object({ rank: z.number().int(), address: z.string(), percentage: Decimal, value: Decimal.nullable().optional() })) }),
  }),
});

export interface Holder {
  readonly rank: number;
  readonly address: string;
  readonly percentage: string;
  readonly valueUsd: string | null;
}

/** The token's biggest holders, as anyone can see them on a public chain (for /community). */
export function parseHolders(json: unknown, limit: number): Holder[] | undefined {
  const p = HolderRows.safeParse(json);
  if (!p.success) return undefined;
  return p.data.data.attributes.holders
    .filter((h) => h.rank >= 1)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((h) => ({ rank: h.rank, address: h.address, percentage: h.percentage, valueUsd: h.value ?? null }));
}

export function parseTop10Pct(json: unknown): number | undefined {
  const p = HoldersReply.safeParse(json);
  if (!p.success) return undefined;
  const top = p.data.data.attributes.holders.filter((h) => h.rank >= 1 && h.rank <= 10);
  if (top.length < 10) return undefined;
  return top.reduce((s, h) => s + Number(h.percentage), 0);
}

export function parsePools(json: unknown, mint: string): PoolFacts | undefined {
  const p = PoolsReply.safeParse(json);
  if (!p.success) return undefined;
  const token = p.data.data.find((d) => d.attributes.address === mint);
  if (token === undefined) return undefined;
  const pool = p.data.included?.find((i) => i.type === undefined || i.type === "pool");
  const a = pool?.attributes;
  return {
    priceUsd: token.attributes.price_usd ?? undefined,
    totalReserveUsd: token.attributes.total_reserve_in_usd ?? undefined,
    topPool:
      a === undefined
        ? undefined
        : {
            name: a.name,
            address: a.address,
            priceUsd: a.base_token_price_usd ?? undefined,
            reserveUsd: a.reserve_in_usd ?? undefined,
            h1: a.transactions === undefined ? undefined : { buys: a.transactions.h1.buys, sells: a.transactions.h1.sells },
            h24:
              a.transactions === undefined
                ? undefined
                : { buys: a.transactions.h24.buys, sells: a.transactions.h24.sells, sellers: a.transactions.h24.sellers, buyers: a.transactions.h24.buyers },
          },
  };
}

/** A non-negative decimal string in USD as micro-USD, rounded down (BigInt: used for limits). */
export function decimalToMicro(text: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(text)) throw new RangeError(`not a decimal: ${text}`);
  const [whole = "0", frac = ""] = text.split(".");
  return BigInt(whole) * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
}

/** Micro-USD as a plain "1234.56" (two decimals, rounded down) for messages. */
export function formatMicroUsdPlain(micro: bigint): string {
  const cents = micro / 10_000n;
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export type LiquidityCheck = { readonly ok: true } | { readonly ok: false; readonly reason: "unknown" } | { readonly ok: false; readonly reason: "too_large"; readonly capMicro: bigint };

/**
 * The dealer's size limit (D10): a quote may be at most `maxShareBps` of the money in the
 * token's pools. Unknown liquidity refuses: we can't tell how big the market is.
 */
export function liquidityLimit(usdMicro: bigint, totalReserveUsd: string | undefined, maxShareBps: number): LiquidityCheck {
  if (totalReserveUsd === undefined) return { ok: false, reason: "unknown" };
  const capMicro = (decimalToMicro(totalReserveUsd) * BigInt(maxShareBps)) / 10_000n;
  return usdMicro <= capMicro ? { ok: true } : { ok: false, reason: "too_large", capMicro };
}
