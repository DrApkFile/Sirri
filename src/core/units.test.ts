import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { payoutForRedemption, unitsForContribution } from "./units";
import type { Nav } from "./nav";

const complete = (navMicroUsd: bigint): Nav => ({ kind: "complete", navMicroUsd, lines: [] });
const incomplete: Nav = { kind: "incomplete", partialMicroUsd: 10n, missing: ["MYSTERY"], lines: [] };

describe("A03 contribution refused while NAV is incomplete", () => {
  it("A03: refuses with NAV_INCOMPLETE and names the missing token", () => {
    const r = unitsForContribution(1_000_000n, incomplete, 100n);
    expect(r).toMatchObject({ ok: false, code: "NAV_INCOMPLETE" });
    if (!r.ok) expect(r.detail).toContain("MYSTERY");
  });
  it("A03: redemption is refused too", () => {
    expect(payoutForRedemption(1n, 10n, incomplete, 100n)).toMatchObject({ ok: false, code: "NAV_INCOMPLETE" });
  });
});

describe("units", () => {
  it("first contribution: 1 unit per micro-dollar", () => {
    expect(unitsForContribution(25_000_000n, complete(0n), 0n)).toEqual({ ok: true, value: 25_000_000n });
  });
  it("refuses a first contribution when the club already holds unaccounted value", () => {
    expect(unitsForContribution(1n, complete(5n), 0n)).toMatchObject({ ok: false, code: "NAV_WITHOUT_UNITS" });
  });
  it("later contributions buy at NAV per unit, rounded down", () => {
    // NAV doubled: $10 now buys half as many units as at the start.
    expect(unitsForContribution(10_000_000n, complete(20_000_000n), 10_000_000n)).toEqual({ ok: true, value: 5_000_000n });
  });
  it("refuses a contribution worth less than one unit", () => {
    expect(unitsForContribution(1n, complete(10n ** 12n), 1n)).toMatchObject({ ok: false, code: "AMOUNT_TOO_SMALL" });
  });
  it("refuses redeeming more than you hold", () => {
    expect(payoutForRedemption(11n, 10n, complete(100n), 100n)).toMatchObject({ ok: false, code: "UNITS_EXCEED_HOLDING" });
  });
});

// A02: with no price moves, the club's value changes only by contributions and payouts.
// Then no member can take out more than they put in, and the club never goes negative.
type Op = { kind: "in"; member: number; micro: bigint } | { kind: "out"; member: number; share: number };

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant("in" as const), member: fc.integer({ min: 0, max: 3 }), micro: fc.bigInt({ min: 1n, max: 10n ** 12n }) }),
  fc.record({ kind: fc.constant("out" as const), member: fc.integer({ min: 0, max: 3 }), share: fc.integer({ min: 1, max: 100 }) }),
);

describe("A02 units are fair", () => {
  it("A02: no sequence of contributions and redemptions extracts more than was put in (no price moves)", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        let nav = 0n;
        let outstanding = 0n;
        const units = [0n, 0n, 0n, 0n];
        const putIn = [0n, 0n, 0n, 0n];
        const takenOut = [0n, 0n, 0n, 0n];
        for (const o of ops) {
          if (o.kind === "in") {
            const r = unitsForContribution(o.micro, { kind: "complete", navMicroUsd: nav, lines: [] }, outstanding);
            if (!r.ok) continue;
            units[o.member] = (units[o.member] ?? 0n) + r.value;
            outstanding += r.value;
            nav += o.micro;
            putIn[o.member] = (putIn[o.member] ?? 0n) + o.micro;
          } else {
            const held = units[o.member] ?? 0n;
            const redeem = (held * BigInt(o.share)) / 100n;
            const r = payoutForRedemption(redeem, held, { kind: "complete", navMicroUsd: nav, lines: [] }, outstanding);
            if (!r.ok) continue;
            units[o.member] = held - redeem;
            outstanding -= redeem;
            nav -= r.value;
            takenOut[o.member] = (takenOut[o.member] ?? 0n) + r.value;
          }
          expect(nav >= 0n).toBe(true);
          expect(outstanding >= 0n).toBe(true);
        }
        for (let m = 0; m < 4; m++) {
          // whatever is still held, redeemed now, plus what was taken, never exceeds what was put in
          const held = units[m] ?? 0n;
          const rest = held > 0n && outstanding > 0n ? (held * nav) / outstanding : 0n;
          expect((takenOut[m] ?? 0n) + rest <= (putIn[m] ?? 0n)).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });
});
