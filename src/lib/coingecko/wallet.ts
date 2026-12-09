// Pure parsing of CoinGecko's onchain wallet data for "What strangers can see about your
// wallet": token balances and profit and loss on Solana. Shapes checked against CoinGecko's docs
// (wallet-token-balances, wallet-pnl) and live Pro API replies on 9 Dec 2026. CoinGecko sends
// the PnL totals as strings, or as the number 0 for a wallet with no trades: both are accepted
// and kept as decimal text. Missing values stay null and show as "—".
import { z } from "zod";

export const WALLET_ROWS = 10;
export const balancesPath = (address: string) => `/onchain/wallets/${address}/balances`;
export const pnlPath = (address: string) => `/onchain/wallets/${address}/pnl`;
export const BALANCES_QUERY = { networks: "solana", sort: "value_usd_desc", per_page: String(WALLET_ROWS) } as const;
export const PNL_QUERY = { networks: "solana", sort: "total_buy_usd_desc", per_page: String(WALLET_ROWS) } as const;

const SIGNED_DECIMAL = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;
const Decimal = z.union([z.string().regex(SIGNED_DECIMAL), z.number().finite().transform((n) => String(n))]);
const MaybeDecimal = Decimal.nullable().optional().transform((v) => v ?? null);
const Count = z.number().int().nonnegative();

const BalancesReply = z.object({
  data: z.object({
    attributes: z.object({
      total_value_usd: MaybeDecimal,
      total_holdings: Count.nullable().optional(),
      balances: z.array(
        z.object({
          network: z.string(),
          address: z.string(),
          symbol: z.string(),
          name: z.string(),
          balance: MaybeDecimal,
          value_usd: MaybeDecimal,
        }),
      ),
    }),
  }),
});

const PnlReply = z.object({
  data: z.object({
    attributes: z.object({
      total_realized_pnl_usd: MaybeDecimal,
      total_unrealized_pnl_usd: MaybeDecimal,
      total_tokens: Count.nullable().optional(),
      token_stats: z.array(
        z.object({
          network: z.string(),
          address: z.string(),
          symbol: z.string(),
          realized_pnl_usd: MaybeDecimal,
          unrealized_pnl_usd: MaybeDecimal,
          total_buy_count: Count,
          total_sell_count: Count,
          total_buy_usd: MaybeDecimal,
          total_sell_usd: MaybeDecimal,
        }),
      ),
    }),
  }),
});

export interface WalletHolding {
  readonly address: string;
  readonly symbol: string;
  readonly name: string;
  readonly amount: string | null;
  readonly valueUsd: string | null;
}

export interface WalletBalances {
  readonly totalValueUsd: string | null;
  readonly totalHoldings: number | null;
  readonly holdings: readonly WalletHolding[];
}

export interface TokenTrades {
  readonly address: string;
  readonly symbol: string;
  readonly buys: number;
  readonly sells: number;
  readonly boughtUsd: string | null;
  readonly soldUsd: string | null;
  readonly realizedUsd: string | null;
  readonly unrealizedUsd: string | null;
}

export interface WalletPnl {
  readonly realizedUsd: string | null;
  readonly unrealizedUsd: string | null;
  readonly tokensTraded: number | null;
  readonly tokens: readonly TokenTrades[];
}

export function parseWalletBalances(json: unknown): WalletBalances | undefined {
  const p = BalancesReply.safeParse(json);
  if (!p.success) return undefined;
  const a = p.data.data.attributes;
  return {
    totalValueUsd: a.total_value_usd,
    totalHoldings: a.total_holdings ?? null,
    holdings: a.balances
      .filter((b) => b.network === "solana")
      .slice(0, WALLET_ROWS)
      .map((b) => ({ address: b.address, symbol: b.symbol, name: b.name, amount: b.balance, valueUsd: b.value_usd })),
  };
}

export function parseWalletPnl(json: unknown): WalletPnl | undefined {
  const p = PnlReply.safeParse(json);
  if (!p.success) return undefined;
  const a = p.data.data.attributes;
  return {
    realizedUsd: a.total_realized_pnl_usd,
    unrealizedUsd: a.total_unrealized_pnl_usd,
    tokensTraded: a.total_tokens ?? null,
    tokens: a.token_stats
      .filter((t) => t.network === "solana")
      .slice(0, WALLET_ROWS)
      .map((t) => ({
        address: t.address,
        symbol: t.symbol,
        buys: t.total_buy_count,
        sells: t.total_sell_count,
        boughtUsd: t.total_buy_usd,
        soldUsd: t.total_sell_usd,
        realizedUsd: t.realized_pnl_usd,
        unrealizedUsd: t.unrealized_pnl_usd,
      })),
  };
}
