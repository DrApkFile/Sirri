// The run record must refuse incomplete or malformed input and never call an unknown a PASS.
import { describe, expect, it } from "vitest";
import { PRIVATE_LEGS, parseRunArgs, runVerdict, tableCheck } from "../../scripts/lib/runRecord";

const sig = (c: string) => c.repeat(88);
const full = [
  `create=${sig("A")}`,
  `setup-propose=${sig("B")}`,
  `setup-approve=${sig("C")}`,
  `setup-execute=${sig("D")}`,
  `topup=${sig("E")}`,
  `contribute=${sig("F")}`,
  `contribute=${sig("G")}`,
  `buy-propose=${sig("H")}`,
  `buy-approve=${sig("J")}`,
  `table-create=${sig("K")}`,
  `settle=${sig("L")}`,
];
const without = (step: string) => full.filter((a) => !a.startsWith(`${step}=`));

describe("record-run arguments", () => {
  it("accepts a full atomic run, with two contributions", () => {
    const p = parseRunArgs(full);
    expect(p.ok).toBe(true);
    expect(p.ok && p.entries.filter((e) => e.step === "contribute")).toHaveLength(2);
  });
  it("accepts a buy proposed in two wallet prompts and the optional steps left out", () => {
    const p = parseRunArgs([...without("topup").filter((a) => !a.startsWith("table-create=") && !a.startsWith("buy-approve=")), `buy-propose=${sig("M")}`]);
    expect(p.ok).toBe(true);
  });
  it("needs a contribution from two members, so shares mean something", () => {
    const p = parseRunArgs(full.filter((a) => a !== `contribute=${sig("G")}`));
    expect(p).toMatchObject({ ok: false });
    expect(!p.ok && p.problems.join("|")).toMatch(/contribute needs 2, got 1/);
  });
  it("names every missing required step, including the settlement", () => {
    const p = parseRunArgs(without("settle").filter((a) => !a.startsWith("setup-execute=")));
    expect(p).toMatchObject({ ok: false });
    expect(!p.ok && p.problems.join("|")).toMatch(/missing setup-execute.*missing settle/);
  });
  it("takes the dealer-first fallback only as deliver + pay-execute, never mixed with settle", () => {
    const fallback = [...without("settle"), `deliver=${sig("N")}`, `pay-execute=${sig("P")}`];
    expect(parseRunArgs(fallback).ok).toBe(true);
    expect(parseRunArgs([...without("settle"), `deliver=${sig("N")}`]).ok).toBe(false);
    expect(parseRunArgs([...full, `deliver=${sig("N")}`, `pay-execute=${sig("P")}`]).ok).toBe(false);
  });
  it("refuses an unknown step, a non-signature and a duplicate step or signature", () => {
    expect(parseRunArgs([...full, `refund=${sig("Q")}`]).ok).toBe(false);
    expect(parseRunArgs([...full.slice(1), "create=0xdeadbeef"]).ok).toBe(false);
    expect(parseRunArgs([...full, `settle=${sig("Q")}`]).ok).toBe(false);
    expect(parseRunArgs([...full, `setup-approve=${sig("A")}`]).ok).toBe(false);
  });
  it("runs A09 on every contribution and the settlement, not on public steps", () => {
    expect(PRIVATE_LEGS).toEqual(expect.arrayContaining(["contribute", "settle", "deliver", "pay-execute"]));
    expect(PRIVATE_LEGS).not.toContain("topup");
    expect(PRIVATE_LEGS).not.toContain("buy-propose");
  });
});

describe("record-run lookup-table check (D7)", () => {
  const dealer = "Dea1er111111111111111111111111111111111111";
  const mint = "Mint11111111111111111111111111111111111111";
  const table = { address: "Tab1e11111111111111111111111111111111111111", authority: dealer, addresses: ["Vau1t1111111111111111111111111111111111111"] };
  it("passes the dealer's table that lists no mint", () => {
    expect(tableCheck([table], dealer, [mint]).verdict).toBe("PASS");
  });
  it("fails a table that lists a mint, belongs to someone else, or is missing", () => {
    expect(tableCheck([{ ...table, addresses: [...table.addresses, mint] }], dealer, [mint]).verdict).toBe("FAIL");
    expect(tableCheck([{ ...table, authority: null }], dealer, [mint]).verdict).toBe("FAIL");
    expect(tableCheck([], dealer, [mint]).verdict).toBe("FAIL");
  });
  it("is unknown, never PASS, when the tables couldn't be read", () => {
    expect(tableCheck(null, dealer, [mint]).verdict).toBe("UNKNOWN");
  });
});

describe("record-run verdict", () => {
  const landed = { kind: "landed", slot: 1, blockTime: 1 } as const;
  it("passes only when every tx landed and every check passed", () => {
    expect(runVerdict([landed, landed], ["PASS", "PASS"])).toBe("PASS");
  });
  it("fails on a failed tx or a failed check", () => {
    expect(runVerdict([landed, { kind: "failed", slot: 2, error: "x" }], ["PASS"])).toBe("FAIL");
    expect(runVerdict([landed], ["FAIL", "PASS"])).toBe("FAIL");
  });
  it("is inconclusive, never PASS, when a tx or a check is unknown", () => {
    expect(runVerdict([landed, { kind: "not_found" }], ["PASS"])).toBe("INCONCLUSIVE");
    expect(runVerdict([landed], ["UNKNOWN"])).toBe("INCONCLUSIVE");
  });
});
