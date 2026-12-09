import { describe, expect, it } from "vitest";
import type { Nav } from "./nav";
import { formatChangeBps, sinceJoined } from "./performance";
import type { CheckedLedger, LedgerEntry } from "./shares";

const PRICE = { usd: { mantissa: 1n, exponent: 0 }, source: "coingecko:/simple/price", pricedAtSec: 1 };

function entry(seq: number, member: string, microUsd: bigint, navBefore: bigint, unitsBefore: bigint, units: bigint, at: number): LedgerEntry {
  return { seq, member, signature: `sig${seq}`, payMint: "SOL", amountBase: 1n, decimals: 9, price: PRICE, microUsd, navBeforeMicroUsd: navBefore, unitsBefore, units, recordedAtSec: at };
}

// A starts the club with $100 (100,000,000 units at $0.000001). The club grows to $200; B adds
// $100 at that value (50,000,000 units). Total 150,000,000 units.
const A = entry(0, "A", 100_000_000n, 0n, 0n, 100_000_000n, 1_000);
const B = entry(1, "B", 100_000_000n, 200_000_000n, 100_000_000n, 50_000_000n, 2_000);
const ledger: CheckedLedger = { totalUnits: 150_000_000n, byMember: new Map([["A", 100_000_000n], ["B", 50_000_000n]]), entries: [A, B], open: undefined };
const complete = (micro: bigint): Nav => ({ kind: "complete", navMicroUsd: micro, lines: [] });

describe("since you joined", () => {
  it("measures the first member from the value they put in per unit", () => {
    expect(sinceJoined(ledger, complete(330_000_000n), "A")).toEqual({ kind: "known", joinedAtSec: 1_000, addedMicroUsd: 100_000_000n, changeBps: 12_000n });
  });
  it("measures a later member from the club's value per unit just before their payment", () => {
    expect(sinceJoined(ledger, complete(330_000_000n), "B")).toMatchObject({ kind: "known", changeBps: 1_000n });
    expect(sinceJoined(ledger, complete(270_000_000n), "B")).toMatchObject({ kind: "known", changeBps: -1_000n });
  });
  it("adds every payment a member made, but measures from the first", () => {
    const again = entry(2, "A", 30_000_000n, 300_000_000n, 150_000_000n, 15_000_000n, 3_000);
    const l: CheckedLedger = { ...ledger, totalUnits: 165_000_000n, entries: [A, B, again] };
    expect(sinceJoined(l, complete(330_000_000n), "A")).toMatchObject({ addedMicroUsd: 130_000_000n, joinedAtSec: 1_000, changeBps: 10_000n });
  });
  it("is unknown while the club's value is incomplete, never a guessed number", () => {
    const incomplete: Nav = { kind: "incomplete", partialMicroUsd: 1n, missing: ["X"], lines: [] };
    expect(sinceJoined(ledger, incomplete, "A")).toEqual({ kind: "unknown", reason: "value_incomplete" });
  });
  it("says not joined for a wallet with no payments", () => {
    expect(sinceJoined(ledger, complete(1n), "C")).toEqual({ kind: "not_joined" });
  });
  it("formats basis points with a sign", () => {
    expect([formatChangeBps(12_000n), formatChangeBps(-5n), formatChangeBps(0n)]).toEqual(["+120.00%", "−0.05%", "0.00%"]);
  });
});
