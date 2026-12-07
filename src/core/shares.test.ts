import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { checkLedger, contributionEntry, sharesOf, type LedgerEntry, type PaymentCheck } from "./shares";
import type { Nav } from "./nav";

const SOL = "SOL";
const PRICE = { usd: { mantissa: 150n, exponent: 0 }, source: "coingecko:/simple/price", pricedAtSec: 1_000 };
const MAX_AGE = 300;
const nav = (micro: bigint): Nav => ({ kind: "complete", navMicroUsd: micro, lines: [] });
const lamports = (sol: number) => BigInt(sol * 1e9);

/** Builds a valid ledger by replaying contributions against a vault that only ever grows by them. */
function ledgerOf(contributions: readonly { member: string; amount: bigint }[]): { entries: LedgerEntry[]; payments: Map<string, PaymentCheck> } {
  const entries: LedgerEntry[] = [];
  const payments = new Map<string, PaymentCheck>();
  let held = 0n;
  let units = 0n;
  for (const [i, c] of contributions.entries()) {
    held += c.amount;
    const navAfter = nav((held * 150n * 1_000_000n) / 1_000_000_000n);
    const e = contributionEntry({ seq: i, member: c.member, signature: `sig${i}`, payMint: SOL, amountBase: c.amount, decimals: 9, price: PRICE, navAfter, unitsBefore: units, recordedAtSec: 1_010 });
    if (!e.ok) throw new Error(e.detail);
    entries.push(e.value);
    payments.set(`sig${i}`, { kind: "confirmed", payMint: SOL, amountBase: c.amount });
    units += e.value.units;
  }
  return { entries, payments };
}

describe("shares ledger (D8)", () => {
  it("A12: accepts a ledger built from real contributions and splits the club by units", () => {
    const { entries, payments } = ledgerOf([
      { member: "ada", amount: lamports(1) },
      { member: "tunde", amount: lamports(3) },
    ]);
    const checked = checkLedger(entries, payments, MAX_AGE);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    const shares = sharesOf(checked.value, nav(600_000_000n));
    expect(shares.map((s) => [s.member, s.shareBps])).toEqual([
      ["tunde", 7_500n],
      ["ada", 2_500n],
    ]);
    expect(shares[0]?.valueMicroUsd).toBe(450_000_000n);
  });

  it("A12: refuses a payment the chain doesn't confirm", () => {
    const { entries, payments } = ledgerOf([{ member: "ada", amount: lamports(1) }]);
    payments.set("sig0", { kind: "unconfirmed", reason: "no such private payment" });
    const r = checkLedger(entries, payments, MAX_AGE);
    expect(r.ok ? undefined : r.code).toBe("CONTRIBUTION_UNCONFIRMED");
  });

  it("A12: refuses an entry that claims more than the chain shows", () => {
    const { entries, payments } = ledgerOf([{ member: "ada", amount: lamports(1) }]);
    payments.set("sig0", { kind: "confirmed", payMint: SOL, amountBase: lamports(1) - 1n });
    const r = checkLedger(entries, payments, MAX_AGE);
    expect(r.ok ? undefined : r.code).toBe("LEDGER_BROKEN");
  });

  it("A12: refuses the same payment claimed twice", () => {
    const { entries, payments } = ledgerOf([
      { member: "ada", amount: lamports(1) },
      { member: "tunde", amount: lamports(1) },
    ]);
    const second = entries[1];
    if (second === undefined) throw new Error("setup");
    entries[1] = { ...second, signature: "sig0" };
    const r = checkLedger(entries, payments, MAX_AGE);
    expect(r.ok ? undefined : r.detail).toContain("claimed twice");
  });

  it("A12: refuses a ledger with an entry dropped from the middle", () => {
    const { entries, payments } = ledgerOf([
      { member: "ada", amount: lamports(1) },
      { member: "tunde", amount: lamports(2) },
      { member: "ada", amount: lamports(1) },
    ]);
    const dropped = [entries[0], entries[2]].filter((e): e is LedgerEntry => e !== undefined).map((e, i) => ({ ...e, seq: i }));
    const r = checkLedger(dropped, payments, MAX_AGE);
    expect(r.ok ? undefined : r.code).toBe("LEDGER_BROKEN");
  });

  it("A12: refuses minted units that don't follow from the formula", () => {
    const { entries, payments } = ledgerOf([
      { member: "ada", amount: lamports(1) },
      { member: "tunde", amount: lamports(1) },
    ]);
    const second = entries[1];
    if (second === undefined) throw new Error("setup");
    entries[1] = { ...second, units: second.units + 1n };
    const r = checkLedger(entries, payments, MAX_AGE);
    expect(r.ok ? undefined : r.detail).toContain("formula");
  });

  it("A12: refuses an entry priced with a stale price", () => {
    const { entries, payments } = ledgerOf([{ member: "ada", amount: lamports(1) }]);
    const first = entries[0];
    if (first === undefined) throw new Error("setup");
    entries[0] = { ...first, recordedAtSec: first.price.pricedAtSec + MAX_AGE + 1 };
    const r = checkLedger(entries, payments, MAX_AGE);
    expect(r.ok ? undefined : r.code).toBe("LEDGER_BROKEN");
  });

  it("refuses to mint units while the club's value is incomplete", () => {
    const e = contributionEntry({
      seq: 0, member: "ada", signature: "s", payMint: SOL, amountBase: 1n, decimals: 9, price: PRICE,
      navAfter: { kind: "incomplete", partialMicroUsd: 0n, missing: ["tSPYx"], lines: [] }, unitsBefore: 0n, recordedAtSec: 1_000,
    });
    expect(e.ok ? undefined : e.code).toBe("NAV_INCOMPLETE");
  });

  it("refuses a payment the club's balance doesn't show yet", () => {
    const e = contributionEntry({ seq: 0, member: "ada", signature: "s", payMint: SOL, amountBase: lamports(1), decimals: 9, price: PRICE, navAfter: nav(0n), unitsBefore: 0n, recordedAtSec: 1_000 });
    expect(e.ok ? undefined : e.code).toBe("CONTRIBUTION_UNCONFIRMED");
  });

  it("shows no dollar value for a share while the club's value is incomplete", () => {
    const { entries, payments } = ledgerOf([{ member: "ada", amount: lamports(1) }]);
    const checked = checkLedger(entries, payments, MAX_AGE);
    if (!checked.ok) throw new Error(checked.detail);
    const [share] = sharesOf(checked.value, { kind: "incomplete", partialMicroUsd: 1n, missing: ["x"], lines: [] });
    expect(share?.valueMicroUsd).toBeNull();
  });

  it("A02: shown shares never add up to more than 100%, and member values never exceed the club's", () => {
    const failures: unknown[] = [];
    fc.assert(
      fc.property(
        fc.array(fc.record({ member: fc.constantFrom("a", "b", "c"), amount: fc.bigInt({ min: 1_000n, max: 10n ** 12n }) }), { minLength: 1, maxLength: 12 }),
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        (contributions, clubValue) => {
          const { entries, payments } = ledgerOf(contributions);
          const checked = checkLedger(entries, payments, MAX_AGE);
          if (!checked.ok) return; // a contribution worth under one unit is refused by design
          const shares = sharesOf(checked.value, nav(clubValue));
          const bps = shares.reduce((s, x) => s + x.shareBps, 0n);
          const value = shares.reduce((s, x) => s + (x.valueMicroUsd ?? 0n), 0n);
          if (bps > 10_000n || value > clubValue) failures.push({ contributions, clubValue, bps, value });
        },
      ),
      { numRuns: 2_000 },
    );
    expect(failures).toEqual([]);
  });
});
