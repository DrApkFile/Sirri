// Cash-outs (PRD §3.4) in the shares ledger: units burn while the vote is open or once paid,
// come back if it is cancelled, and a paid one must match what the vault really paid.
import { describe, expect, it } from "vitest";
import { checkLedger, contributionEntry, navNetOfOpen, redemptionEntry, redemptionKey, type AnyEntry, type CheckedLedger, type PaymentCheck, type RedemptionCheck } from "./shares";
import type { Nav } from "./nav";

const SOL = "SOL";
const PRICE = { usd: { mantissa: 150n, exponent: 0 }, source: "coingecko:/simple/price", pricedAtSec: 1_000 };
const nav = (micro: bigint): Nav => ({ kind: "complete", navMicroUsd: micro, lines: [] });

function twoMembers(): { entries: AnyEntry[]; payments: Map<string, PaymentCheck>; ledger: CheckedLedger } {
  const a = contributionEntry({ seq: 0, member: "ada", signature: "sig0", payMint: SOL, amountBase: 1_000_000_000n, decimals: 9, price: PRICE, navAfter: nav(150_000_000n), unitsBefore: 0n, recordedAtSec: 1_010 });
  if (!a.ok) throw new Error(a.detail);
  const b = contributionEntry({ seq: 1, member: "tunde", signature: "sig1", payMint: SOL, amountBase: 1_000_000_000n, decimals: 9, price: PRICE, navAfter: nav(300_000_000n), unitsBefore: a.value.units, recordedAtSec: 1_010 });
  if (!b.ok) throw new Error(b.detail);
  const payments = new Map<string, PaymentCheck>([
    ["sig0", { kind: "confirmed", payMint: SOL, amountBase: 1_000_000_000n }],
    ["sig1", { kind: "confirmed", payMint: SOL, amountBase: 1_000_000_000n }],
  ]);
  const checked = checkLedger([a.value, b.value], payments, 300);
  if (!checked.ok) throw new Error(checked.detail);
  return { entries: [a.value, b.value], payments, ledger: checked.value };
}

function cashOut(ledger: CheckedLedger, units: bigint, available = 10_000_000_000n) {
  return redemptionEntry({ seq: ledger.entries.length, member: "ada", recipient: "11111111111111111111111111111111", transactionIndex: 5n, payMint: SOL, decimals: 9, price: PRICE, nav: nav(300_000_000n), units, ledger, available, recordedAtSec: 1_010 });
}

const check = (c: RedemptionCheck) => new Map([[redemptionKey(5n), c]]);

describe("cash-out (redemption) entries", () => {
  it("pays the member's share of the club in SOL, rounded down, and burns the units once paid", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, ledger.byMember.get("ada") ?? 0n);
    if (!r.ok) throw new Error(r.detail);
    expect(r.value.payoutMicroUsd).toBe(150_000_000n);
    expect(r.value.amountBase).toBe(1_000_000_000n);
    const after = checkLedger([...entries, r.value], payments, 300, check({ kind: "paid", payMint: SOL, amountBase: r.value.amountBase }));
    expect(after.ok && after.value.byMember.has("ada")).toBe(false);
    expect(after.ok && after.value.totalUnits).toBe(ledger.byMember.get("tunde"));
  });
  it("burns the units while the vote is open, and the payout is owed out of the club's value", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    const open = checkLedger([...entries, r.value], payments, 300, check({ kind: "open" }));
    expect(open.ok && open.value.open?.seq).toBe(2);
    expect(navNetOfOpen(nav(300_000_000n), r.value, PRICE.usd)).toMatchObject({ navMicroUsd: 300_000_000n - 999n }); // 6,666 lamports at $150, rounded down
    expect(navNetOfOpen(nav(300_000_000n), r.value, undefined).kind).toBe("incomplete");
  });
  it("gives the units back when the vote is cancelled or rejected", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    const voided = checkLedger([...entries, r.value], payments, 300, check({ kind: "void" }));
    expect(voided.ok && voided.value.totalUnits).toBe(ledger.totalUnits);
  });
  it("refuses a paid cash-out whose real payment differs from its record", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    expect(checkLedger([...entries, r.value], payments, 300, check({ kind: "paid", payMint: SOL, amountBase: r.value.amountBase + 1n }))).toMatchObject({ ok: false, code: "LEDGER_BROKEN" });
    expect(checkLedger([...entries, r.value], payments, 300)).toMatchObject({ ok: false, code: "REDEMPTION_UNCONFIRMED" });
  });
  it("refuses a record whose payout doesn't follow from the formula", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    const greedy = { ...r.value, amountBase: r.value.amountBase * 2n };
    expect(checkLedger([...entries, greedy], payments, 300, check({ kind: "paid", payMint: SOL, amountBase: greedy.amountBase }))).toMatchObject({ ok: false, code: "LEDGER_BROKEN" });
  });
  it("refuses more units than the member holds, a second open cash-out, and a payout the vault can't cover", () => {
    const { entries, payments, ledger } = twoMembers();
    expect(cashOut(ledger, (ledger.byMember.get("ada") ?? 0n) + 1n)).toMatchObject({ ok: false, code: "UNITS_EXCEED_HOLDING" });
    expect(cashOut(ledger, 1_000_000n, 1n)).toMatchObject({ ok: false, code: "REDEMPTION_NEEDS_CASH" });
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    const open = checkLedger([...entries, r.value], payments, 300, check({ kind: "open" }));
    if (!open.ok) throw new Error(open.detail);
    expect(cashOut(open.value, 1_000n)).toMatchObject({ ok: false, code: "REDEMPTION_OPEN" });
  });
  it("refuses entries recorded after a cash-out that is still open", () => {
    const { entries, payments, ledger } = twoMembers();
    const r = cashOut(ledger, 1_000n);
    if (!r.ok) throw new Error(r.detail);
    const later = { ...entries[1]!, seq: 3, signature: "sig9" } as AnyEntry;
    payments.set("sig9", { kind: "confirmed", payMint: SOL, amountBase: 1_000_000_000n });
    expect(checkLedger([...entries, r.value, later], payments, 300, check({ kind: "open" }))).toMatchObject({ ok: false, code: "LEDGER_BROKEN" });
  });
});
