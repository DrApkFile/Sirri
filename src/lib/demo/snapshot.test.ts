// The demo page must show only what was recorded, never a key, and only landed transactions.
import { describe, expect, it } from "vitest";
import { sharesOf } from "@/core/shares";
import { demoHoldings, demoLedger, demoTransactions, parseDemoSnapshot, type DemoSnapshot } from "./snapshot";

const club = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const member = (c: string) => c.repeat(44);
const sig = (c: string) => c.repeat(88);
const snap: DemoSnapshot = {
  recorded: true,
  network: "devnet",
  club: { name: "Run 3", multisig: club, vault: "CXUb85aJcEtr985Qec4q98DTh1PDYnHKnQFKgFY7LeD9", theme: "xstocks" },
  readAt: "2026-12-08T09:00:00.000Z",
  slot: "530752400",
  holdings: [{ mint: "SOL", amountBase: "150000000", decimals: 9 }],
  shares: [
    { member: member("A"), units: "3000" },
    { member: member("B"), units: "1000" },
  ],
  ledger: { contributions: 2, cashOutsPaid: 1 },
};

describe("demo club snapshot", () => {
  it("accepts a recorded snapshot and the not-yet-recorded placeholder", () => {
    expect(parseDemoSnapshot(snap)).toEqual(snap);
    expect(parseDemoSnapshot({ recorded: false })).toEqual({ recorded: false });
  });
  it("refuses any extra field, so a club key can't ride along", () => {
    expect(parseDemoSnapshot({ ...snap, k: "AAAA" })).toBeUndefined();
    expect(parseDemoSnapshot({ ...snap, club: { ...snap.club, seed: "AAAA" } })).toBeUndefined();
    expect(parseDemoSnapshot({ recorded: false, inviteUrl: "https://x/join/y#k=z" })).toBeUndefined();
  });
  it("refuses amounts that aren't whole numbers (no floats, no placeholders)", () => {
    expect(parseDemoSnapshot({ ...snap, holdings: [{ mint: "SOL", amountBase: "1.5", decimals: 9 }] })).toBeUndefined();
    expect(parseDemoSnapshot({ ...snap, shares: [{ member: member("A"), units: "-1" }] })).toBeUndefined();
  });
  it("turns recorded shares into the same percentages members see", () => {
    const shares = sharesOf(demoLedger(snap), { kind: "complete", navMicroUsd: 400_000_000n, lines: [] });
    expect(shares.map((s) => [s.member, s.shareBps, s.valueMicroUsd])).toEqual([
      [member("A"), 7500n, 300_000_000n],
      [member("B"), 2500n, 100_000_000n],
    ]);
    expect(demoHoldings(snap)).toEqual([{ mint: "SOL", amountBase: 150_000_000n, decimals: 9 }]);
  });
  it("lists only landed transactions, and the cash-out only if it was this club's", () => {
    const run = { steps: [{ step: "create", signature: sig("A"), chain: { kind: "landed" } }, { step: "settle", signature: sig("B"), chain: { kind: "failed" } }, { step: "topup", signature: sig("C"), chain: { kind: "landed" } }] };
    const cashOut = { multisig: club, steps: [{ step: "payout", signature: sig("D"), chain: { kind: "landed" } }] };
    expect(demoTransactions(run, cashOut, club)).toEqual([
      { label: "Club created", signature: sig("A") },
      { label: "Cash-out paid privately", signature: sig("D") },
    ]);
    expect(demoTransactions(run, { ...cashOut, multisig: "Other1111111111111111111111111111111" }, club)).toHaveLength(1);
    expect(demoTransactions(null, null, club)).toEqual([]);
  });
});
