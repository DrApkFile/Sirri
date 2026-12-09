// Plain-language token checks from CoinGecko onchain data (P1). Missing data is
// `unknown`, never "safe". Each reason names the endpoint it came from.

export interface VettingInput {
  readonly info:
    | {
        readonly mintAuthority: string | null | undefined;
        readonly freezeAuthority: string | null | undefined;
        readonly gtScore: number | null | undefined;
        /** Developer's share of the supply, 0–100 as text; null = CoinGecko names no developer. */
        readonly developerHoldingPct?: string | null | undefined;
      }
    | undefined;
  readonly top10HolderPct: number | undefined; // 0–100, from top_holders
  /** Money in the token's pools (USD), from tokens/multi; undefined = unknown. */
  readonly liquidityUsd?: number | undefined;
  /** Trades on its biggest pool in the last 24 h, from tokens/multi?include=top_pools. */
  readonly last24h?: { readonly buys: number; readonly sells: number } | undefined;
  /** Change in the number of holders over 30 days, in percent, from holders_chart. */
  readonly holdersChange30dPct?: number | undefined;
}

export interface VettingReason {
  readonly level: "warn" | "unknown";
  readonly text: string;
  readonly source: string;
}

export type Vetting =
  | { readonly kind: "no_warnings"; readonly checked: readonly string[] }
  | { readonly kind: "warnings"; readonly reasons: readonly VettingReason[] };

export interface VettingLimits {
  readonly concentrationWarnPct: number;
  readonly gtScoreWarn: number;
  /** Below this much money in its pools, the market is small (USD). Omit to skip the check. */
  readonly liquidityWarnUsd?: number;
  /** Sells at least this many times the buys in 24 h is heavy selling. Omit to skip the check. */
  readonly sellRatioWarn?: number;
  /** A developer holding more than this share of the supply (percent) is a warning. Omit to skip. */
  readonly developerHoldingWarnPct?: number;
  /** Holders falling by at least this much in 30 days (percent) is a warning. Omit to skip. */
  readonly holderDropWarnPct?: number;
}

/** Sirri's own thresholds for the "Before you vote" check (not CoinGecko's). */
export const VETTING_LIMITS: VettingLimits = { concentrationWarnPct: 50, gtScoreWarn: 40, liquidityWarnUsd: 100_000, sellRatioWarn: 2, developerHoldingWarnPct: 10, holderDropWarnPct: 10 };

const INFO ="/onchain/networks/solana/tokens/{address}/info";
const HOLDERS = "/onchain/networks/solana/tokens/{address}/top_holders";
const POOLS = "/onchain/networks/solana/tokens/multi/{address}?include=top_pools";
const HOLDERS_CHART = "/onchain/networks/solana/tokens/{address}/holders_chart?days=30";

export function vetToken(input: VettingInput, limits: VettingLimits): Vetting {
  const reasons: VettingReason[] = [];
  const { info } = input;
  if (info === undefined) {
    reasons.push({ level: "unknown", text: "We couldn't load this token's details, so we can't check it.", source: INFO });
  } else {
    authority(reasons, info.mintAuthority, "Someone can still create more of this token.", "mint authority");
    authority(reasons, info.freezeAuthority, "Someone can freeze holders' tokens.", "freeze authority");
    if (info.gtScore === null || info.gtScore === undefined) {
      reasons.push({ level: "unknown", text: "No trust score is available for this token.", source: INFO });
    } else if (info.gtScore < limits.gtScoreWarn) {
      reasons.push({ level: "warn", text: `Low trust score (${info.gtScore.toFixed(0)}/100).`, source: INFO });
    }
  }
  if (input.top10HolderPct === undefined) {
    reasons.push({ level: "unknown", text: "We couldn't see who holds this token.", source: HOLDERS });
  } else if (input.top10HolderPct > limits.concentrationWarnPct) {
    reasons.push({ level: "warn", text: `The 10 largest holders own ${input.top10HolderPct.toFixed(0)}% of it.`, source: HOLDERS });
  }
  const checked = [INFO, HOLDERS];
  if (limits.liquidityWarnUsd !== undefined) {
    checked.push(POOLS);
    if (input.liquidityUsd === undefined) reasons.push({ level: "unknown", text: "We couldn't see how much money is in its markets.", source: POOLS });
    else if (input.liquidityUsd < limits.liquidityWarnUsd) {
      reasons.push({ level: "warn", text: `Small market: about $${Math.round(input.liquidityUsd).toLocaleString("en-US")} in its pools, so the price can jump.`, source: POOLS });
    }
  }
  if (limits.sellRatioWarn !== undefined) {
    if (input.last24h === undefined) reasons.push({ level: "unknown", text: "We couldn't see recent buying and selling.", source: POOLS });
    else if (input.last24h.sells >= limits.sellRatioWarn * Math.max(1, input.last24h.buys)) {
      reasons.push({
        level: "warn",
        text: `Heavy selling: ${input.last24h.sells.toLocaleString("en-US")} sells and ${input.last24h.buys.toLocaleString("en-US")} buys in the last 24 hours.`,
        source: POOLS,
      });
    }
  }
  if (limits.developerHoldingWarnPct !== undefined) developer(reasons, info, limits.developerHoldingWarnPct);
  if (limits.holderDropWarnPct !== undefined) {
    checked.push(HOLDERS_CHART);
    const change = input.holdersChange30dPct;
    if (change === undefined) reasons.push({ level: "unknown", text: "We couldn't see how its number of holders changed this month.", source: HOLDERS_CHART });
    else if (change <= -limits.holderDropWarnPct) reasons.push({ level: "warn", text: `Holders are leaving: ${Math.abs(change).toFixed(1)}% fewer than 30 days ago.`, source: HOLDERS_CHART });
  }
  return reasons.length === 0 ? { kind: "no_warnings", checked } : { kind: "warnings", reasons };

  function developer(out: VettingReason[], token: VettingInput["info"], warnPct: number): void {
    if (token === undefined) return; // already reported: the token's details didn't load
    const pct = token.developerHoldingPct;
    if (pct === undefined) out.push({ level: "unknown", text: "We couldn't check how much its developer holds.", source: INFO });
    else if (pct === null) out.push({ level: "unknown", text: "CoinGecko names no developer wallet for it, so we can't say how much its developer holds.", source: INFO });
    else if (Number(pct) > warnPct) out.push({ level: "warn", text: `Its developer holds ${Number(pct).toFixed(1)}% of the supply.`, source: INFO });
  }

  /** CoinGecko's token info answers "yes" or "no" (checked live, 9 Dec); null or anything else is not known. */
  function authority(out: VettingReason[], value: string | null | undefined, warnText: string, label: string): void {
    if (value === "yes") out.push({ level: "warn", text: warnText, source: INFO });
    else if (value !== "no") out.push({ level: "unknown", text: `We couldn't check the ${label}.`, source: INFO });
  }
}
