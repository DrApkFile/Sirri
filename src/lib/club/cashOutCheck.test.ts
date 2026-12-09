import { describe, expect, it } from "vitest";
import type { RedemptionEntry } from "@/core/shares";
import { judgeCashOut, type CashOutRead } from "./cashOutCheck";

const SOL = "So11111111111111111111111111111111111111112";
const MIRROR = "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a";
const KEY = "ab".repeat(32);
const entry: RedemptionEntry = {
  kind: "redemption",
  seq: 2,
  member: "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV",
  recipient: "64BLmdWyw1yqdbbVFz5qfXv6NDmPHRmoAa9xSHPEFrmH",
  transactionIndex: 3n,
  payMint: SOL,
  amountBase: 12_345_678n,
  decimals: 9,
  price: { usd: { mantissa: 6070n, exponent: 2 }, source: "coingecko:/simple/price", pricedAtSec: 1_900_000_000 },
  payoutMicroUsd: 749_382n,
  navBeforeMicroUsd: 2_000_000n,
  unitsBefore: 2_000_000n,
  units: 749_382n,
  recordedAtSec: 1_900_000_010,
};
const good: CashOutRead = {
  deltas: new Map([[SOL, -12_345_678n], [MIRROR, 0n]]),
  rows: [{ kind: "privateTransfer", direction: "outbound", asset: SOL, amount: 12_345_678n, toViewingKey: KEY }],
  recipientViewingKey: KEY,
  expiresAtSec: 1_900_001_000,
};
const NOW = 1_900_000_100;

describe("cash-out approver check", () => {
  it("passes when the vault loses exactly the recorded amount, all to the member's account", () => {
    expect(judgeCashOut(entry, good, NOW)).toEqual({ ok: true, value: { amountBase: 12_345_678n, payMint: SOL, expiresAtSec: 1_900_001_000 } });
  });

  it("refuses a vault loss one lamport more than the record", () => {
    const r = judgeCashOut(entry, { ...good, deltas: new Map([[SOL, -12_345_679n]]) }, NOW);
    expect(r).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses a payment to someone else's account", () => {
    const r = judgeCashOut(entry, { ...good, rows: [{ ...good.rows[0]!, toViewingKey: "cd".repeat(32) }] }, NOW);
    expect(r).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses a vote that also moves another token", () => {
    const r = judgeCashOut(entry, { ...good, deltas: new Map([[SOL, -12_345_678n], [MIRROR, -1n]]) }, NOW);
    expect(r).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses when the club key reads no payment (nothing decrypts)", () => {
    const r = judgeCashOut(entry, { ...good, deltas: new Map(), rows: [] }, NOW);
    expect(r).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses a recipient that isn't registered with Rings", () => {
    const r = judgeCashOut(entry, { ...good, recipientViewingKey: undefined }, NOW);
    expect(r).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses a split payment whose parts go to two accounts", () => {
    const rows = [
      { ...good.rows[0]!, amount: 12_000_000n },
      { ...good.rows[0]!, amount: 345_678n, toViewingKey: "cd".repeat(32) },
    ];
    expect(judgeCashOut(entry, { ...good, rows }, NOW)).toMatchObject({ ok: false, code: "REDEMPTION_MISMATCH" });
  });

  it("refuses a payment whose proof has run out (executing would fail)", () => {
    expect(judgeCashOut(entry, good, 1_900_001_000)).toMatchObject({ ok: false, code: "PAYMENT_EXPIRING" });
  });
});
