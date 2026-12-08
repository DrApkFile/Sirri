// Recovering lost share records: only this member's payments, in chain order, never twice,
// and never a later payment priced against money no unit owns yet.
import { describe, expect, it } from "vitest";
import type { HistoryRow } from "./ledger";
import { inboundPayments, planRecovery } from "./recover";

const SOL = "11111111111111111111111111111111";
const TOKEN = "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a";
const row = (signature: string, slot: bigint, over: Partial<HistoryRow> = {}): HistoryRow => ({ signature, direction: "inbound", kind: "privateTransfer", asset: SOL, amount: 1_000n, slot, index: 0n, ...over });
// A pays first (slot 10), B second (20), a buy pays out (30) and brings a token in (30).
const history: HistoryRow[] = [
  row("B", 20n, { amount: 2_000n }),
  row("A", 10n),
  row("buy", 30n, { direction: "outbound", amount: 500n }),
  row("buy", 30n, { asset: TOKEN, amount: 7n, index: 1n }),
];

describe("inbound payments", () => {
  it("lists private SOL payments into the vault oldest first, not outbound rows or token deliveries", () => {
    expect(inboundPayments(history, SOL).map((p) => [p.signature, p.amountBase])).toEqual([
      ["A", 1_000n],
      ["B", 2_000n],
    ]);
  });
  it("sums the rows of one payment and leaves out one that brought in two tokens", () => {
    const split = [row("A", 10n), row("A", 10n, { index: 1n, amount: 5n }), row("X", 11n), row("X", 11n, { asset: TOKEN, index: 1n })];
    expect(inboundPayments(split, SOL)).toEqual([{ signature: "A", slot: 10n, index: 0n, payMint: SOL, amountBase: 1_005n }]);
  });
});

describe("Find my payments", () => {
  it("records the first payment into an empty ledger as the club's first (worth nothing before it)", () => {
    const plan = planRecovery(history, SOL, new Set(), new Set(["A"]), 0n);
    expect(plan.record.map((r) => [r.payment.signature, r.mode])).toEqual([["A", "first"]]);
    expect(plan.blocked).toEqual([]);
  });
  it("won't record a later payment into an empty ledger: the earlier member has to go first", () => {
    const plan = planRecovery(history, SOL, new Set(), new Set(["B"]), 0n);
    expect(plan.record).toEqual([]);
    expect(plan.blocked.map((b) => b.payment.signature)).toEqual(["B"]);
  });
  it("once units exist, records the rest valued against the club as it is now", () => {
    const plan = planRecovery(history, SOL, new Set(["A"]), new Set(["B"]), 1_000n);
    expect(plan.record.map((r) => [r.payment.signature, r.mode])).toEqual([["B", "after"]]);
  });
  it("records several of one member's payments in chain order, the first one starting the ledger", () => {
    const plan = planRecovery(history, SOL, new Set(), new Set(["B", "A"]), 0n);
    expect(plan.record.map((r) => [r.payment.signature, r.mode])).toEqual([
      ["A", "first"],
      ["B", "after"],
    ]);
  });
  it("is idempotent: a recorded payment is counted, never recorded again", () => {
    const plan = planRecovery(history, SOL, new Set(["A", "B"]), new Set(["A", "B"]), 3_000n);
    expect(plan).toEqual({ record: [], blocked: [], alreadyRecorded: 2 });
  });
  it("ignores other members' payments", () => {
    expect(planRecovery(history, SOL, new Set(), new Set(["someone else"]), 0n)).toEqual({ record: [], blocked: [], alreadyRecorded: 0 });
  });
  it("doesn't call a payment first if anything reached the vault before it", () => {
    const withEarlier = [row("gift", 5n, { kind: "deposit" }), ...history];
    expect(planRecovery(withEarlier, SOL, new Set(), new Set(["A"]), 0n).blocked.map((b) => b.payment.signature)).toEqual(["A"]);
  });
});
