// A buy can be cancelled only when it can't settle: no price attached, or its price ran out.
import { describe, expect, it } from "vitest";
import { cancelOption, type CancelInput } from "./cancel";

const base: CancelInput = { status: "approved", boundAtSec: 1_000, nowSec: 1_000 + 31 * 60, windowSec: 30 * 60, threshold: 2, voters: 2, rejectedBy: [], cancelledBy: [], me: "A" };

describe("cancel a buy (4d)", () => {
  it("offers to cancel an approved buy with no price attached (e.g. a dead buy after the server lost it), needing the threshold's votes", () => {
    expect(cancelOption({ ...base, boundAtSec: undefined })).toEqual({ kind: "can", instruction: "cancel", have: 0, need: 2, why: "no dealer price is attached to it" });
  });
  it("offers to cancel once the attached price's window has passed", () => {
    expect(cancelOption(base)).toMatchObject({ kind: "can", why: "its price ran out" });
  });
  it("refuses while the attached price still holds", () => {
    expect(cancelOption({ ...base, nowSec: 1_000 + 20 * 60 })).toEqual({ kind: "no", why: "its price holds for 10 more minutes" });
  });
  it("rejects an open vote: in a 2-of-2 one reject is enough, in a 2-of-3 two are", () => {
    expect(cancelOption({ ...base, status: "active" })).toMatchObject({ kind: "can", instruction: "reject", need: 1 });
    expect(cancelOption({ ...base, status: "active", voters: 3 })).toMatchObject({ kind: "can", instruction: "reject", need: 2 });
  });
  it("says the member already voted, with the count", () => {
    expect(cancelOption({ ...base, cancelledBy: ["A"] })).toEqual({ kind: "voted", have: 1, need: 2 });
  });
  it("offers nothing for a buy that is done, cancelled or rejected", () => {
    for (const status of ["executed", "cancelled", "rejected", "missing"] as const) expect(cancelOption({ ...base, status }).kind).toBe("no");
  });
  it("a cash-out can be called off at any time, even while a price would still hold", () => {
    expect(cancelOption({ ...base, nowSec: 1_000, anytime: "any member can call off a cash-out" })).toMatchObject({ kind: "can", instruction: "cancel", why: "any member can call off a cash-out" });
  });
});
