// What the devnet dealer sells. Each devnet "test mirror" is priced with its mainnet
// asset's CoinGecko price and is labelled "test mirror" wherever it is shown (D6).

export interface MirrorAsset {
  readonly symbol: string;
  readonly name: string;
  /** The real token in plain words, for main text (the symbol in brackets). */
  readonly realName: string;
  readonly devnetMint: string;
  readonly decimals: number;
  readonly pricedBy: { readonly kind: "solana_mint"; readonly mainnetMint: string };
  /** The real token's CoinGecko coin id, to find it in theme lists. */
  readonly coingeckoId: string;
  /**
   * Set for mirrors made by `npm run mirror:add`: the devnet mint is the account derived from the
   * dealer's address and this seed (createWithSeed, SPL Token program), so a rerun finds it.
   */
  readonly mintSeed?: string;
  /** Made by the dealer when a club first bought the real token (D13); listed by /api/dealer/mirrors. */
  readonly onDemand?: boolean;
}

/** A tokenized stock (xStocks) mirror made by `npm run mirror:add`: 8 decimals, as on mainnet. */
function xstock(symbol: string, company: string, realSymbol: string, devnetMint: string, mainnetMint: string, coingeckoId: string): MirrorAsset {
  return {
    symbol,
    name: `Tokenized ${company} (${realSymbol}), test mirror`,
    realName: `tokenized ${company} (${realSymbol})`,
    devnetMint,
    decimals: 8,
    pricedBy: { kind: "solana_mint", mainnetMint },
    coingeckoId,
    mintSeed: `mirror-${symbol}`,
  };
}

/** The first mirror (tSPYx) is the one the demo seed buys; new mirrors go after it. */
export const TEST_MIRRORS: readonly MirrorAsset[] = [
  {
    symbol: "tSPYx",
    name: "Tokenized S&P 500 (SPYx), test mirror",
    realName: "tokenized S&P 500 (SPYx)",
    devnetMint: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a", // made by spike T6, 6 decimals
    decimals: 6,
    // SPYx (xStocks) mainnet mint, checked against Solscan/Solflare/KuCoin listings, 3 Dec 2026.
    pricedBy: { kind: "solana_mint", mainnetMint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
    // CoinGecko's coin id for that mint (its onchain token info, `coingecko_coin_id`, 8 Dec 2026).
    coingeckoId: "sp500-xstock",
  },
  // Made by `npm run mirror:add` (9 Dec 2026). Mainnet mints and coin ids checked that day
  // against mainnet (Token-2022 mints, 8 decimals) and CoinGecko's onchain token info, which
  // also priced each one (evidence/mirrors-devnet.json).
  xstock("tNVDAx", "NVIDIA", "NVDAx", "54mq8qRAAH5D8U4uvmjhyzQDSkYKzRsdCmcyqKqHwKAc", "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", "nvidia-xstock"),
  xstock("tTSLAx", "Tesla", "TSLAx", "Fe7mkxi1YJviXdCVNyYECnjP6EnAgsf8YUvehRGewSx4", "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", "tesla-xstock"),
  xstock("tAAPLx", "Apple", "AAPLx", "4iebAj9aeZWYtfdsFQbnBFX4wBdWGL5GzAuDCujPwFJu", "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", "apple-xstock"),
  xstock("tQQQx", "Nasdaq-100", "QQQx", "AtqaPf1WRSyRaR3wzS5h2tznGjR9MmFwdR5cubKGfBE7", "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ", "nasdaq-xstock"),
];

/** Every fixed mirror above is a tokenized stock (xStocks); their real mints get the stock bar (D15). */
export const XSTOCK_MAINNET_MINTS: ReadonlySet<string> = new Set(TEST_MIRRORS.map((m) => m.pricedBy.mainnetMint));

/** Clubs pay in SOL (lamports), priced by CoinGecko id "solana". */
export const PAY_ASSET = { symbol: "SOL", coingeckoId: "solana", decimals: 9 } as const;

export const mirrorSeed = (m: MirrorAsset): string | undefined => (m.onDemand === true ? undefined : m.mintSeed);

// On-demand mirrors (D13) come from the server's registry at run time: the browser loads them
// with `loadMirrors` (src/lib/dealer/mirrorsClient.ts), the server with `serverMirrors`.
let onDemand: readonly MirrorAsset[] = [];

/** Replaces the known on-demand mirrors (never one that shares a mint with a fixed mirror). */
export function registerOnDemand(list: readonly MirrorAsset[]): void {
  const fixed = new Set(TEST_MIRRORS.map((m) => m.devnetMint));
  onDemand = list.filter((m) => m.onDemand === true && !fixed.has(m.devnetMint));
}

/** Every mirror the dealer sells: the fixed ones first (tSPYx first), then the on-demand ones known so far. */
export function allMirrors(): readonly MirrorAsset[] {
  return [...TEST_MIRRORS, ...onDemand];
}

export function mirrorByMint(mint: string): MirrorAsset | undefined {
  return allMirrors().find((m) => m.devnetMint === mint);
}

export function mirrorByMainnetMint(mainnetMint: string): MirrorAsset | undefined {
  return allMirrors().find((m) => m.pricedBy.mainnetMint === mainnetMint);
}
