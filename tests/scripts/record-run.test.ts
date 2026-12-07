// The run record must refuse incomplete or malformed input and never call an unknown a PASS.
import { describe, expect, it } from "vitest";
import { parseRunArgs, runVerdict } from "../../scripts/lib/runRecord";

const sig = (c: string) => c.repeat(88);
const full = [
  `create=${sig("A")}`,
  `setup-propose=${sig("B")}`,
  `setup-execute=${sig("C")}`,
  `contribute=${sig("D")}`,
  `pay-propose=${sig("E")}`,
  `pay-approve=${sig("F")}`,
  `pay-approve=${sig("G")}`,
  `deliver=${sig("H")}`,
  `pay-execute=${sig("J")}`,
];

describe("record-run arguments", () => {
  it("accepts a full run, with repeated approvals", () => {
    const p = parseRunArgs(full);
    expect(p.ok).toBe(true);
    expect(p.ok && p.entries.filter((e) => e.step === "pay-approve")).toHaveLength(2);
  });
  it("names every missing required step", () => {
    const p = parseRunArgs(full.filter((a) => !a.startsWith("deliver=") && !a.startsWith("contribute=")));
    expect(p).toMatchObject({ ok: false });
    expect(!p.ok && p.problems.join("|")).toMatch(/missing contribute.*missing deliver/);
  });
  it("refuses an unknown step, a non-signature and a duplicate step or signature", () => {
    expect(parseRunArgs([...full, `refund=${sig("K")}`]).ok).toBe(false);
    expect(parseRunArgs([...full.slice(1), "create=0xdeadbeef"]).ok).toBe(false);
    expect(parseRunArgs([...full, `deliver=${sig("K")}`]).ok).toBe(false);
    expect(parseRunArgs([...full, `setup-approve=${sig("A")}`]).ok).toBe(false);
  });
});

describe("record-run verdict", () => {
  const landed = { kind: "landed", slot: 1, blockTime: 1 } as const;
  it("passes only when every tx landed and every private leg passed A09", () => {
    expect(runVerdict([landed, landed], ["PASS", "PASS"])).toBe("PASS");
  });
  it("fails on a failed tx or an A09 failure", () => {
    expect(runVerdict([landed, { kind: "failed", slot: 2, error: "x" }], ["PASS"])).toBe("FAIL");
    expect(runVerdict([landed], ["FAIL", "PASS"])).toBe("FAIL");
  });
  it("is inconclusive, never PASS, when a tx or an A09 result is unknown", () => {
    expect(runVerdict([landed, { kind: "not_found" }], ["PASS"])).toBe("INCONCLUSIVE");
    expect(runVerdict([landed], ["UNKNOWN"])).toBe("INCONCLUSIVE");
  });
});
