// Theme picks: widely held Solana tokens from CoinGecko's pool megafilter. Its holder filters
// (`holder_count_min`, `top_10_holders_percentage_max`) are inputs only: the reply has no holder
// fields (docs, pools-megafilter, and live replies, 9 Dec 2026), so the page states the filter,
// never a per-token holder number. Pure parsing; duplicates of one token are dropped.
import { z } from "zod";

export const PICK_FILTER = { holderCountMin: 1000, top10PctMax: 50, reserveUsdMin: 100_000 } as const;

export const PICKS_PATH =
  `/onchain/pools/megafilter?networks=solana&holder_count_min=${PICK_FILTER.holderCountMin}` +
  `&top_10_holders_percentage_max=${PICK_FILTER.top10PctMax}&reserve_in_usd_min=${PICK_FILTER.reserveUsdMin}` +
  `&checks=on_coingecko&sort=h24_volume_usd_desc&include=base_token&page=1`;

const Decimal = z.string().regex(/^\d+(\.\d+)?([eE][-+]?\d+)?$/);
const Ref = z.object({ data: z.object({ id: z.string() }).nullable() });

const MegafilterReply = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        name: z.string(),
        base_token_price_usd: Decimal.nullable().optional(),
        reserve_in_usd: Decimal.nullable().optional(),
        volume_usd: z.object({ h24: Decimal.nullable().optional() }).partial().optional(),
        price_change_percentage: z.object({ h24: z.string().nullable().optional() }).partial().optional(),
      }),
      relationships: z.object({ base_token: Ref }),
    }),
  ),
  included: z
    .array(z.object({ id: z.string(), type: z.string(), attributes: z.object({ address: z.string(), symbol: z.string(), name: z.string(), coingecko_coin_id: z.string().nullable().optional() }) }))
    .optional(),
});

export interface ThemePick {
  readonly address: string;
  readonly symbol: string;
  readonly name: string;
  readonly coinId: string | null;
  readonly priceUsd: string | null;
  readonly volume24hUsd: string | null;
  readonly change24hPct: number | null;
}

/** Up to `limit` distinct base tokens, in CoinGecko's order (24 h volume, biggest first). */
export function parsePicks(json: unknown, limit: number): ThemePick[] | undefined {
  const p = MegafilterReply.safeParse(json);
  if (!p.success) return undefined;
  const tokens = new Map((p.data.included ?? []).filter((i) => i.type === "token").map((i) => [i.id, i.attributes]));
  const seen = new Set<string>();
  const out: ThemePick[] = [];
  for (const pool of p.data.data) {
    const ref = pool.relationships.base_token.data?.id;
    const token = ref === undefined ? undefined : tokens.get(ref);
    if (token === undefined || seen.has(token.address)) continue;
    seen.add(token.address);
    const change = Number(pool.attributes.price_change_percentage?.h24 ?? Number.NaN);
    out.push({
      address: token.address,
      symbol: token.symbol,
      name: token.name,
      coinId: token.coingecko_coin_id ?? null,
      priceUsd: pool.attributes.base_token_price_usd ?? null,
      volume24hUsd: pool.attributes.volume_usd?.h24 ?? null,
      change24hPct: Number.isFinite(change) ? change : null,
    });
    if (out.length === limit) break;
  }
  return out;
}
