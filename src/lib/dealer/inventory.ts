// What the devnet dealer sells. Each devnet "test mirror" is priced with its mainnet
// asset's CoinGecko price and is labelled "test mirror" wherever it is shown (D6).

export interface MirrorAsset {
  readonly symbol: string;
  readonly name: string;
  readonly devnetMint: string;
  readonly decimals: number;
  readonly pricedBy: { readonly kind: "solana_mint"; readonly mainnetMint: string };
}

export const TEST_MIRRORS: readonly MirrorAsset[] = [
  {
    symbol: "tSPYx",
    name: "S&P 500 (test mirror of SPYx)",
    devnetMint: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a", // made by spike T6, 6 decimals
    decimals: 6,
    // SPYx (xStocks) mainnet mint, checked against Solscan/Solflare/KuCoin listings, 3 Dec 2026.
    pricedBy: { kind: "solana_mint", mainnetMint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
  },
];

/** Clubs pay in SOL (lamports), priced by CoinGecko id "solana". */
export const PAY_ASSET = { symbol: "SOL", coingeckoId: "solana", decimals: 9 } as const;

export function mirrorByMint(mint: string): MirrorAsset | undefined {
  return TEST_MIRRORS.find((m) => m.devnetMint === mint);
}
