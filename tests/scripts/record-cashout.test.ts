// The cash-out record must refuse incomplete input and only pass Squads calls on the named club.
import { describe, expect, it } from "vitest";
import { parseCashOutArgs, stepShape } from "../../scripts/lib/cashOutRecord";

const sig = (c: string) => c.repeat(88);
const club = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const full = ["--multisig", club, `propose=${sig("A")}`, `approve=${sig("B")}`, `payout=${sig("C")}`];
const programs = { squads: "SQDS4ep65T869zMMBKyuUq6SqxqmmWbVKXonbpTvPoTSf", rings: "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW" };

describe("record-cashout arguments", () => {
  it("accepts the three signatures of a cash-out with the club named", () => {
    const p = parseCashOutArgs(full);
    expect(p).toMatchObject({ ok: true, multisig: club });
    expect(p.ok && p.entries.map((e) => e.step)).toEqual(["propose", "approve", "payout"]);
  });
  it("accepts a cash-out with no separate approval (a 1-of-n club)", () => {
    expect(parseCashOutArgs(full.filter((a) => !a.startsWith("approve="))).ok).toBe(true);
  });
  it("names a missing payout, a missing club and a duplicate", () => {
    const p = parseCashOutArgs([`propose=${sig("A")}`, `approve=${sig("A")}`]);
    expect(p.ok).toBe(false);
    expect(!p.ok && p.problems.join("|")).toMatch(/--multisig.*missing payout.*given twice/);
  });
  it("refuses an unknown step, a bad signature and a second payout", () => {
    expect(parseCashOutArgs([...full, `refund=${sig("D")}`]).ok).toBe(false);
    expect(parseCashOutArgs([...full.slice(0, 4), "payout=0xdead"]).ok).toBe(false);
    expect(parseCashOutArgs([...full, `payout=${sig("D")}`]).ok).toBe(false);
  });
});

describe("record-cashout step shape", () => {
  it("passes a payout that runs Squads and Rings on this club", () => {
    expect(stepShape("payout", [club, programs.squads, programs.rings], club, programs).verdict).toBe("PASS");
  });
  it("fails a payout without Rings, and any step on another club", () => {
    expect(stepShape("payout", [club, programs.squads], club, programs).verdict).toBe("FAIL");
    expect(stepShape("propose", ["Other1111111111111111111111111111111", programs.squads], club, programs).verdict).toBe("FAIL");
  });
  it("never passes a transaction it couldn't read", () => {
    expect(stepShape("approve", null, club, programs).verdict).toBe("UNKNOWN");
  });
});
