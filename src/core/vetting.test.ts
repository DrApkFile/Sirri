import { describe, expect, it } from "vitest";
import { vetToken } from "./vetting";

const LIMITS = { concentrationWarnPct: 50, gtScoreWarn: 40 };

describe("vetting", () => {
  it("missing data is unknown, never safe", () => {
    const v = vetToken({ info: undefined, top10HolderPct: undefined }, LIMITS);
    expect(v.kind).toBe("warnings");
    if (v.kind === "warnings") expect(v.reasons.every((r) => r.level === "unknown")).toBe(true);
  });
  it("warns on live mint authority, low score and concentration, naming the endpoint", () => {
    const v = vetToken({ info: { mintAuthority: "yes", freezeAuthority: "no", gtScore: 20 }, top10HolderPct: 80 }, LIMITS);
    expect(v.kind).toBe("warnings");
    if (v.kind !== "warnings") return;
    expect(v.reasons.map((r) => r.level)).toEqual(["warn", "warn", "warn"]);
    expect(v.reasons.every((r) => r.source.startsWith("/onchain/"))).toBe(true);
  });
  it("warns on a small market and heavy selling, and is unknown without the data", () => {
    const limits = { ...LIMITS, liquidityWarnUsd: 100_000, sellRatioWarn: 2 };
    const ok = { info: { mintAuthority: "no", freezeAuthority: "no", gtScore: 90 }, top10HolderPct: 10 };
    const v = vetToken({ ...ok, liquidityUsd: 40_000, last24h: { buys: 100, sells: 250 } }, limits);
    expect(v.kind === "warnings" && v.reasons.map((r) => r.text)).toEqual([
      "Small market: about $40,000 in its pools, so the price can jump.",
      "Heavy selling: 250 sells and 100 buys in the last 24 hours.",
    ]);
    const missing = vetToken(ok, limits);
    expect(missing.kind === "warnings" && missing.reasons.map((r) => r.level)).toEqual(["unknown", "unknown"]);
    expect(vetToken({ ...ok, liquidityUsd: 2_569_576, last24h: { buys: 893, sells: 1431 } }, limits).kind).toBe("no_warnings");
  });
  it("reads CoinGecko's authorities as yes = warn, no = fine, null or other = unknown (never 'none')", () => {
    const texts = (mint: string | null, freeze: string | null) => {
      const v = vetToken({ info: { mintAuthority: mint, freezeAuthority: freeze, gtScore: 90 }, top10HolderPct: 10 }, LIMITS);
      return v.kind === "warnings" ? v.reasons.map((r) => `${r.level}: ${r.text}`) : [];
    };
    expect(texts("no", "no")).toEqual([]);
    expect(texts("yes", "yes")).toEqual(["warn: Someone can still create more of this token.", "warn: Someone can freeze holders' tokens."]);
    expect(texts(null, "Abc")).toEqual(["unknown: We couldn't check the mint authority.", "unknown: We couldn't check the freeze authority."]);
  });
  it("no warnings only when every check had data and passed", () => {
    expect(vetToken({ info: { mintAuthority: "no", freezeAuthority: "no", gtScore: 90 }, top10HolderPct: 10 }, LIMITS).kind).toBe("no_warnings");
  });
  it("warns when the developer holds over the limit, and is unknown when CoinGecko names no developer", () => {
    const limits = { ...LIMITS, developerHoldingWarnPct: 10 };
    const info = { mintAuthority: "no", freezeAuthority: "no", gtScore: 90 };
    const texts = (pct: string | null | undefined) => {
      const v = vetToken({ info: { ...info, developerHoldingPct: pct }, top10HolderPct: 10 }, limits);
      return v.kind === "warnings" ? v.reasons.map((r) => `${r.level}: ${r.text}`) : [];
    };
    expect(texts("10.72")).toEqual(["warn: Its developer holds 10.7% of the supply."]);
    expect(texts("2.5")).toEqual([]);
    expect(texts(null)).toEqual(["unknown: CoinGecko names no developer wallet for it, so we can't say how much its developer holds."]);
    expect(texts(undefined)).toEqual(["unknown: We couldn't check how much its developer holds."]);
  });
  it("warns when holders fall by the limit or more in 30 days, and is unknown without the chart", () => {
    const limits = { ...LIMITS, holderDropWarnPct: 10 };
    const ok = { info: { mintAuthority: "no", freezeAuthority: "no", gtScore: 90 }, top10HolderPct: 10 };
    const v = vetToken({ ...ok, holdersChange30dPct: -12.34 }, limits);
    expect(v.kind === "warnings" && v.reasons.map((r) => [r.level, r.text, r.source])).toEqual([
      ["warn", "Holders are leaving: 12.3% fewer than 30 days ago.", "/onchain/networks/solana/tokens/{address}/holders_chart?days=30"],
    ]);
    expect(vetToken({ ...ok, holdersChange30dPct: -3.5 }, limits).kind).toBe("no_warnings");
    const missing = vetToken(ok, limits);
    expect(missing.kind === "warnings" && missing.reasons.map((r) => r.level)).toEqual(["unknown"]);
  });
});
