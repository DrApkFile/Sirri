// find:run rebuilds a run's signatures from history: every step in its place, only the chosen
// buy, failed transactions left out, and the result must pass record:run's own argument check.
import { describe, expect, it } from "vitest";
import { assembleRun, recordCommand, squadsKind, type RunInput, type TxSummary } from "../../scripts/lib/findRun";

const sig = (c: string) => c.repeat(88);
const tx = (c: string, slot: number, squads: TxSummary["squads"], accounts: string[], over: Partial<TxSummary> = {}): TxSummary => ({ signature: sig(c), slot, failed: false, feePayer: "m", accounts, squads, topLevelRings: false, ...over });
const indexOf = new Map<string, bigint>([
  ["p1", 1n],
  ["t1", 1n],
  ["p2", 2n],
  ["t2", 2n],
  ["p3", 3n],
  ["t3", 3n],
]);
const input: RunInput = {
  clubTxs: [
    tx("A", 10, ["create-multisig"], ["ms"]),
    tx("B", 11, ["tx-create", "proposal-create", "approve"], ["ms", "p1", "t1"]),
    tx("C", 12, ["approve"], ["ms", "p1"]),
    tx("D", 13, ["execute"], ["ms", "p1", "t1"]),
    tx("H", 30, ["tx-create"], ["ms", "t2"]),
    tx("J", 31, ["proposal-create", "approve"], ["ms", "p2"]),
    tx("K", 32, ["approve"], ["ms", "p2"]),
    tx("M", 34, ["execute"], ["ms", "p2", "t2"], { topLevelRings: true }),
    tx("N", 35, ["approve"], ["ms", "p2"], { failed: true }),
    tx("P", 40, ["tx-create", "proposal-create", "approve"], ["ms", "p3", "t3"]),
  ],
  indexOf,
  contributions: [
    { signature: sig("F"), slot: 20 },
    { signature: sig("G"), slot: 22 },
    { signature: sig("Q"), slot: 50 },
  ],
  topups: [{ signature: sig("E"), slot: 19 }, { signature: sig("R"), slot: 5 }],
  tableCreate: { signature: sig("L"), slot: 33 },
  buy: undefined,
};

describe("find:run", () => {
  it("rebuilds a full atomic run that record:run accepts, in chain order", () => {
    const r = assembleRun(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.buy).toBe(2n);
    expect(r.entries.map((e) => `${e.step}:${e.signature[0]}`)).toEqual([
      "create:A", "setup-propose:B", "setup-approve:C", "setup-execute:D", "topup:E", "contribute:F", "contribute:G",
      "buy-propose:H", "buy-propose:J", "buy-approve:K", "table-create:L", "settle:M",
    ]);
    expect(r.notes.join("|")).toMatch(/skipped failed/);
    expect(recordCommand(r.entries)).toMatch(/^npm run record:run -- create=A+ setup-propose=B+/);
  });
  it("leaves out other buys, payments after the settlement and top-ups before the club", () => {
    const r = assembleRun(input);
    const sigs = r.ok ? r.entries.map((e) => e.signature[0]) : [];
    expect(sigs).not.toContain("P");
    expect(sigs).not.toContain("Q");
    expect(sigs).not.toContain("R");
  });
  it("records a chosen buy; one that hasn't settled fails record:run's check, it isn't padded", () => {
    const r = assembleRun({ ...input, buy: 3n });
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.problems.join("|")).toMatch(/missing settle/);
  });
  it("says so when no buy has settled", () => {
    const r = assembleRun({ ...input, clubTxs: input.clubTxs.filter((t) => t.signature[0] !== "M") });
    expect(r).toMatchObject({ ok: false, problems: [expect.stringMatching(/no buy .* has settled/)] });
  });
  it("calls an execute without a private leg beside it the fallback's pay-execute", () => {
    const clubTxs = input.clubTxs.map((t) => (t.signature[0] === "M" ? { ...t, topLevelRings: false } : t));
    const r = assembleRun({ ...input, clubTxs });
    expect(!r.ok && r.problems.join("|")).toMatch(/fallback needs both deliver and pay-execute/);
  });
  it("reads Squads instructions by discriminator", () => {
    expect(squadsKind(Uint8Array.from([144, 37, 164, 136, 188, 216, 42, 248, 1]))).toBe("approve");
    expect(squadsKind(Uint8Array.from([1, 2, 3]))).toBe("other");
  });
});
