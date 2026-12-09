// C4: every price the app values, quotes or records comes from CoinGecko. The one parser that
// makes a price (`src/lib/coingecko/parse.ts`) stamps it with the CoinGecko path it came from;
// the engine accepts only these stamps, so a price from anywhere else is treated as missing.
export const COINGECKO_PRICE_SOURCES = ["coingecko:/simple/token_price/solana", "coingecko:/simple/price"] as const;

export function isCoinGeckoSource(source: string): boolean {
  return (COINGECKO_PRICE_SOURCES as readonly string[]).includes(source);
}
