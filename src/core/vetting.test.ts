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
  it("no warnings only when every check had data and passed", () => {
    expect(vetToken({ info: { mintAuthority: null, freezeAuthority: null, gtScore: 90 }, top10HolderPct: 10 }, LIMITS).kind).toBe("no_warnings");
  });
});
