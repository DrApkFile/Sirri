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
    const v = vetToken({ info: { mintAuthority: "Abc", freezeAuthority: null, gtScore: 20 }, top10HolderPct: 80 }, LIMITS);
    expect(v.kind).toBe("warnings");
    if (v.kind !== "warnings") return;
    expect(v.reasons.map((r) => r.level)).toEqual(["warn", "warn", "warn"]);
    expect(v.reasons.every((r) => r.source.startsWith("/onchain/"))).toBe(true);
  });
  it("warns on a small market and heavy selling, and is unknown without the data", () => {
    const limits = { ...LIMITS, liquidityWarnUsd: 100_000, sellRatioWarn: 2 };
    const ok = { info: { mintAuthority: null, freezeAuthority: null, gtScore: 90 }, top10HolderPct: 10 };
    const v = vetToken({ ...ok, liquidityUsd: 40_000, last24h: { buys: 100, sells: 250 } }, limits);
    expect(v.kind === "warnings" && v.reasons.map((r) => r.text)).toEqual([
      "Small market: about $40,000 in its pools, so the price can jump.",
      "Heavy selling: 250 sells and 100 buys in the last 24 hours.",
    ]);
    const missing = vetToken(ok, limits);
    expect(missing.kind === "warnings" && missing.reasons.map((r) => r.level)).toEqual(["unknown", "unknown"]);
    expect(vetToken({ ...ok, liquidityUsd: 2_569_576, last24h: { buys: 893, sells: 1431 } }, limits).kind).toBe("no_warnings");
  });
  it("no warnings only when every check had data and passed", () => {
    expect(vetToken({ info: { mintAuthority: null, freezeAuthority: null, gtScore: 90 }, top10HolderPct: 10 }, LIMITS).kind).toBe("no_warnings");
  });
});
