// Plain-language token checks from CoinGecko onchain data (P1). Missing data is
// `unknown`, never "safe". Each reason names the endpoint it came from.

export interface VettingInput {
  readonly info:
    | {
        readonly mintAuthority: string | null | undefined;
        readonly freezeAuthority: string | null | undefined;
        readonly gtScore: number | null | undefined;
      }
    | undefined;
  readonly top10HolderPct: number | undefined; // 0–100, from top_holders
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
}

const INFO = "/onchain/networks/solana/tokens/{address}/info";
const HOLDERS = "/onchain/networks/solana/tokens/{address}/top_holders";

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
  return reasons.length === 0 ? { kind: "no_warnings", checked: [INFO, HOLDERS] } : { kind: "warnings", reasons };

  function authority(out: VettingReason[], value: string | null | undefined, warnText: string, label: string): void {
    if (value === undefined) out.push({ level: "unknown", text: `We couldn't check the ${label}.`, source: INFO });
    else if (value !== null && value !== "") out.push({ level: "warn", text: warnText, source: INFO });
  }
}
