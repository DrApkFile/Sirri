import { describe, expect, it } from "vitest";
import { parseWalletBalances, parseWalletPnl } from "./wallet";

const W = "So1ana1111111111111111111111111111111111111";
// Shapes from CoinGecko's docs and live Pro API replies, 9 Dec 2026 (values made small).
const BALANCES = {
  data: {
    id: W,
    type: "wallet_balance",
    attributes: {
      wallet_address: W,
      total_value_usd: "1234.5",
      total_holdings: 3,
      networks: [{ network: "solana", value_usd: "1234.5", holdings: 3, last_updated_at: "2026-12-09T07:56:10Z" }],
      balances: [
        { network: "solana", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", token_type: "spl", name: "USD Coin", symbol: "USDC", decimals: 6, coingecko_coin_id: "usd-coin", balance_raw: "1000000000", balance: "1000", price_usd: "0.9992", value_usd: "999.2", h24_price_change_percentage: "-0.4", total_reserve_in_usd: "1" },
        { network: "solana", address: "Unpriced1111111111111111111111111111111111", token_type: "spl", name: "Odd", symbol: "ODD", decimals: 6, coingecko_coin_id: null, balance_raw: "5", balance: null, price_usd: null, value_usd: null, h24_price_change_percentage: null, total_reserve_in_usd: null },
      ],
    },
  },
};
const PNL = {
  data: {
    id: W,
    type: "wallet_pnl",
    attributes: {
      wallet_address: W,
      total_realized_pnl_usd: "275836.54",
      total_unrealized_pnl_usd: "-40721.47",
      total_tokens: 14,
      networks: [],
      token_stats: [
        { network: "solana", address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL", decimals: 9, realized_pnl_usd: "44868.14", unrealized_pnl_usd: null, average_buy_price_usd: "221.6", average_sell_price_usd: "107.3", total_buy_count: 10, total_sell_count: 25, total_buy_token_amount: "61.2", total_sell_token_amount: "544.4", total_buy_usd: "13583.27", total_sell_usd: "58451.41" },
      ],
    },
  },
};

describe("wallet exposure parsing", () => {
  it("reads holdings with their value, keeping a missing value as null (shown as —)", () => {
    const b = parseWalletBalances(BALANCES);
    expect(b?.totalValueUsd).toBe("1234.5");
    expect(b?.holdings).toEqual([
      { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", amount: "1000", valueUsd: "999.2" },
      { address: "Unpriced1111111111111111111111111111111111", symbol: "ODD", name: "Odd", amount: null, valueUsd: null },
    ]);
  });
  it("reads profit and loss with buy and sell counts per token", () => {
    const p = parseWalletPnl(PNL);
    expect(p).toMatchObject({ realizedUsd: "275836.54", unrealizedUsd: "-40721.47", tokensTraded: 14 });
    expect(p?.tokens[0]).toEqual({ address: "So11111111111111111111111111111111111111112", symbol: "SOL", buys: 10, sells: 25, boughtUsd: "13583.27", soldUsd: "58451.41", realizedUsd: "44868.14", unrealizedUsd: null });
  });
  it("accepts CoinGecko's numeric 0 totals for a wallet that never traded", () => {
    const empty = { data: { attributes: { total_realized_pnl_usd: 0, total_unrealized_pnl_usd: 0, total_tokens: 0, networks: [], token_stats: [] } } };
    expect(parseWalletPnl(empty)).toEqual({ realizedUsd: "0", unrealizedUsd: "0", tokensTraded: 0, tokens: [] });
  });
  it("refuses an off-shape reply rather than showing zeros", () => {
    expect(parseWalletBalances({ data: { attributes: { balances: "none" } } })).toBeUndefined();
    expect(parseWalletPnl({ error: "rate limited" })).toBeUndefined();
    expect(parseWalletPnl({ data: { attributes: { total_realized_pnl_usd: "lots", token_stats: [] } } })).toBeUndefined();
  });
});
