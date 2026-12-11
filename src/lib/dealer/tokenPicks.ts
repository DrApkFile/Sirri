// Which mirrors the Buy sheet offers, and how it groups them (task 23, steps 3-4). Pure.
// - Stocks: the fixed xStocks mirrors in inventory.ts. Tokens: test mirrors of Solana tokens,
//   made by the dealer's on-demand path (D13), which checks Sirri's bar before making one.
// - TOKEN_PICKS are the Solana tokens Sirri proposes to stock ahead of any club asking
//   (`npm run mirror:tokens` checks each against the bar on the server and asks the dealer to
//   make the first three that pass, one of them DeFi). A pick that fails the bar is never made.
// - One bar: every mirror is offered only while it passes Sirri's bar (src/core/buyBar.ts): the
//   fixed xStocks pass the stock bar (XSTOCK_BAR, D15), every other token the same bar as a pasted
//   token (BUY_BAR). One that fails is shown off sale with the failed checks.
// - Suggestions by theme: the club's theme (a CoinGecko category id) against each mirror's
//   themes. The themes are Sirri's grouping by what each project does, not CoinGecko's list.
import { BUY_BAR, XSTOCK_BAR, type BarCheck, type BuyBar, type BuyBarLimits } from "@/core/buyBar";
import { XSTOCK_MAINNET_MINTS, type MirrorAsset } from "./inventory";

export type MirrorKind = "stock" | "token";

export interface TokenPick {
  readonly symbol: string;
  readonly name: string;
  /** The real token's mainnet mint (checked by the bar script against mainnet and CoinGecko). */
  readonly mainnetMint: string;
  readonly themes: readonly string[];
  readonly defi: boolean;
}

const DEFI = "decentralized-finance-defi";
const SOLANA = "solana-ecosystem";

/** Candidates, DeFi first. The bar decides which are stocked; JUP is left out (top 10 hold 64.7%, 9 Dec). */
export const TOKEN_PICKS: readonly TokenPick[] = [
  { symbol: "RAY", name: "Raydium", mainnetMint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", themes: [DEFI, SOLANA], defi: true },
  { symbol: "ORCA", name: "Orca", mainnetMint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", themes: [DEFI, SOLANA], defi: true },
  { symbol: "JTO", name: "Jito", mainnetMint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", themes: [DEFI, SOLANA], defi: true },
  { symbol: "DRIFT", name: "Drift", mainnetMint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7", themes: [DEFI, SOLANA], defi: true },
  { symbol: "KMNO", name: "Kamino", mainnetMint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS", themes: [DEFI, SOLANA], defi: true },
  { symbol: "BONK", name: "Bonk", mainnetMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", themes: ["meme-token", SOLANA], defi: false },
  { symbol: "WIF", name: "dogwifhat", mainnetMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", themes: ["meme-token", SOLANA], defi: false },
];

/** Tokenized stocks: what the xStocks mirrors are about. */
const STOCK_THEMES: readonly string[] = ["xstocks-ecosystem", "real-world-assets-rwa"];

/** How many picks `mirror:tokens` stocks. */
export const TOKEN_MIRRORS_WANTED = 3;

export const mirrorKind = (m: MirrorAsset): MirrorKind => (m.onDemand === true ? "token" : "stock");

export function themesOf(m: MirrorAsset): readonly string[] {
  if (mirrorKind(m) === "stock") return STOCK_THEMES;
  return TOKEN_PICKS.find((p) => p.mainnetMint === m.pricedBy.mainnetMint)?.themes ?? [];
}

/** The picks to stock: those that passed the bar, in list order, up to `wanted`, with at least one DeFi token; undefined if that can't be met. */
export function choosePicks(passed: ReadonlySet<string>, wanted = TOKEN_MIRRORS_WANTED, picks: readonly TokenPick[] = TOKEN_PICKS): readonly TokenPick[] | undefined {
  const ok = picks.filter((p) => passed.has(p.mainnetMint));
  const firstDefi = ok.find((p) => p.defi);
  if (firstDefi === undefined || ok.length < wanted) return undefined;
  const rest = ok.filter((p) => p !== firstDefi).slice(0, wanted - 1);
  return [firstDefi, ...rest];
}

/** A mirror's standing against the bar, as the Buy sheet read it. */
export type BarStanding = { readonly kind: "checking" } | { readonly kind: "on-sale" } | { readonly kind: "off-sale"; readonly reasons: readonly string[] };

export function standingOf(bar: BuyBar | undefined): BarStanding {
  if (bar === undefined) return { kind: "off-sale", reasons: ["We couldn't check it against Sirri's bar just now."] };
  if (bar.pass) return { kind: "on-sale" };
  return { kind: "off-sale", reasons: bar.checks.filter((c: BarCheck) => c.result === "fail").map((c) => c.text) };
}

export interface PickerGroup {
  readonly label: string;
  readonly mirrors: readonly MirrorAsset[];
}

/**
 * The Buy sheet's groups: mirrors that fit the club's theme first ("Fits your club's theme"),
 * then "Stocks", then "Tokens". Each mirror appears once; empty groups are left out.
 */
export function pickerGroups(mirrors: readonly MirrorAsset[], clubTheme: string): readonly PickerGroup[] {
  const fits = mirrors.filter((m) => themesOf(m).includes(clubTheme));
  const rest = mirrors.filter((m) => !fits.includes(m));
  return [
    { label: "Fits your club's theme", mirrors: fits },
    { label: "Stocks", mirrors: rest.filter((m) => mirrorKind(m) === "stock") },
    { label: "Tokens", mirrors: rest.filter((m) => mirrorKind(m) === "token") },
  ].filter((g) => g.mirrors.length > 0);
}

/** The mirror the sheet selects first: the first on sale in group order, else nothing. */
export function firstOnSale(groups: readonly PickerGroup[], standing: (m: MirrorAsset) => BarStanding): MirrorAsset | undefined {
  for (const g of groups) for (const m of g.mirrors) if (standing(m).kind === "on-sale") return m;
  return undefined;
}

/** The bar a real token is checked against: the stock bar for the fixed xStocks' mints, the token bar for everything else (D15). */
export const barLimitsFor = (mainnetMint: string): BuyBarLimits => (XSTOCK_MAINNET_MINTS.has(mainnetMint) ? XSTOCK_BAR : BUY_BAR);
