// The run record must refuse incomplete or malformed input and never call an unknown a PASS.
import { describe, expect, it } from "vitest";
import { PRIVATE_LEGS, parseRunArgs, runVerdict, solChanges, tableCheck, type SolInput, type SystemMove } from "../../scripts/lib/runRecord";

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

describe("record-run public SOL changes (live run 3's settlement)", () => {
  const TREE = "777pvSGe5LaBd9nCczvE2FXEauiwtfGJ5XRpjKyniGor";
  const RINGS = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
  const MEMBER = "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV";
  const DEALER = "H1GBciCKUpcA2qM92wHDaFLvtAqU2Fov3EuXNeCJqyLz";
  const VAULT = "CXUb85aJcEtr985Qec4q98DTh1PDYnHKnQFKgFY7LeD9";
  const R1 = "7hPKi2PAVCbrFPtijgsuypGLWHoVyzN4BMJ2biXjegrm";
  const R2 = "74kJUja1WUeCv1KoRAiVK13Bjmz5ZcuuAgCkRbBPpmVx";
  // Balances as getTransaction reported them for 2oEXgrz7… (8 Dec).
  const settlement = (vaultAfter = 4_407_900n, extra: SystemMove[] = []): SolInput => ({
    accounts: [MEMBER, DEALER, VAULT, TREE, R1, R2],
    pre: [1_449_340_000n, 145_058_400n, 4_412_900n, 772_176_090_220n, 0n, 0n],
    post: [1_449_330_000n, 145_053_400n, vaultAfter, 772_175_384_370n, 357_925n, 357_925n],
    fee: 10_000n,
    feePayer: MEMBER,
    tree: TREE,
    ringsProgram: RINGS,
    feePerNote: 5_000n,
    moves: [
      { kind: "transfer", source: VAULT, destination: TREE, lamports: 5_000n },
      { kind: "assign", account: R1, owner: RINGS },
      { kind: "transfer", source: DEALER, destination: TREE, lamports: 5_000n },
      { kind: "assign", account: R2, owner: RINGS },
      ...extra,
    ],
  });
  it("explains every change by fixed fees: the member's network fee, 5,000 per note from the vault and the dealer", () => {
    const r = solChanges(settlement());
    expect(r).toMatchObject({ verdict: "PASS", notesSpent: 2, legs: 2, notes: [], problems: [] });
    expect(Object.fromEntries(r.changes.map((c) => [c.account, c.role]))).toEqual({
      [MEMBER]: "network fee",
      [DEALER]: "rings fee",
      [VAULT]: "rings fee",
      [TREE]: "rings tree",
      [R1]: "rings record",
      [R2]: "rings record",
    });
    expect(r.changes.every((c) => c.fixed)).toBe(true);
  });
  it("flags a vault change the fees don't explain (e.g. a public SOL leg sized by the trade)", () => {
    const r = solChanges(settlement(4_407_900n - 2_775_000n));
    expect(r.verdict).toBe("FAIL");
    expect(r.changes.find((c) => c.account === VAULT)).toMatchObject({ role: "unexplained", fixed: false });
  });
  it("flags a public transfer that isn't Rings' fee per note", () => {
    const r = solChanges(settlement(4_407_900n, [{ kind: "transfer", source: VAULT, destination: DEALER, lamports: 1n }]));
    expect(r.verdict).toBe("FAIL");
    expect(r.problems.join("|")).toMatch(/not Rings' fee per note/);
  });
  it("passes a leg that spent two notes: one fee, two records (mirror buy 5hdNDgF4…, 9 Dec), and says so", () => {
    const R3 = "3xR9tCvgTkhneQStSfgmgtbJamYbHAYdDR2nBn2EJVYL";
    const base = settlement();
    const r = solChanges({
      ...base,
      accounts: [...base.accounts, R3],
      pre: [...base.pre, 0n],
      post: [...base.post.slice(0, 3), (base.post[3] as bigint) - 357_925n, ...base.post.slice(4), 357_925n],
      moves: [...base.moves, { kind: "assign", account: R3, owner: RINGS }],
    });
    expect(r).toMatchObject({ verdict: "PASS", notesSpent: 3, legs: 2, problems: [] });
    expect(r.notes?.join("|")).toMatch(/3 notes spent in 2 private legs/);
  });
  it("flags fewer records than legs (a leg always spends a note)", () => {
    const base = settlement();
    const r = solChanges({ ...base, moves: base.moves.filter((m) => !(m.kind === "assign" && m.account === R2)) });
    expect(r.verdict).toBe("FAIL");
    expect(r.problems.join("|")).toMatch(/1 record accounts for 2 private legs/);
  });
  it("is UNKNOWN, never PASS, when balances don't line up", () => {
    expect(solChanges({ ...settlement(), post: [] }).verdict).toBe("UNKNOWN");
  });
});
