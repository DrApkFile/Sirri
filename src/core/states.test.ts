import { describe, expect, it } from "vitest";
import { nextContribution, nextSettlement, nextSetup, nextTrade, settlementEventsFrom, tradeEventsFrom, type TradeEvent } from "./states";

const SEND_EVENTS: readonly TradeEvent[] = ["proposal_created", "threshold_reached", "dealer_delivered", "payment_executed"];

describe("A08 trade state unknown has no resubmit edge", () => {
  it("A08: from unknown, no event leads back to a sending state", () => {
    for (const e of SEND_EVENTS) expect(nextTrade("unknown", e)).toMatchObject({ ok: false, code: "TRANSITION_NOT_ALLOWED" });
  });
  it("A08: only chain observations move unknown", () => {
    expect([...tradeEventsFrom("unknown")].sort()).toEqual(["observed_not_paid", "observed_paid"]);
  });
  it("A08: an ambiguous contribution can only be resolved by observing the chain", () => {
    expect(nextContribution("unknown", "sent")).toMatchObject({ ok: false });
    expect(nextContribution("unknown", "observed_landed")).toEqual({ ok: true, value: "landed" });
  });
});

describe("trade machine", () => {
  it("follows the happy path", () => {
    let s = "quoted" as Parameters<typeof nextTrade>[0];
    for (const e of ["proposal_created", "threshold_reached", "dealer_delivered", "payment_executed"] as const) {
      const r = nextTrade(s, e);
      if (!r.ok) throw new Error(r.detail);
      s = r.value;
    }
    expect(s).toBe("paid");
  });
  it("the dealer can't deliver before the vote passes", () => {
    expect(nextTrade("proposal_created", "dealer_delivered")).toMatchObject({ ok: false });
  });
  it("terminal states accept nothing", () => {
    for (const s of ["paid", "expired", "refused"] as const) expect(tradeEventsFrom(s)).toEqual([]);
  });
});

describe("club setup", () => {
  it("must go in order", () => {
    expect(nextSetup("none", "vault_registered")).toMatchObject({ ok: false });
    expect(nextSetup("multisig_created", "vault_funded")).toEqual({ ok: true, value: "vault_funded" });
  });
});

describe("A08 settlement (D7)", () => {
  it("A08: an unknown settlement can't be signed or sent again; only the chain moves it", () => {
    expect(nextSettlement("unknown", "dealer_signed")).toMatchObject({ ok: false, code: "TRANSITION_NOT_ALLOWED" });
    expect([...settlementEventsFrom("unknown")].sort()).toEqual(["observed_absent", "observed_landed"]);
  });
  it("follows quote, attach, approve, sign, land", () => {
    let s = "quoted" as Parameters<typeof nextSettlement>[0];
    for (const e of ["quote_attached", "threshold_reached", "dealer_signed", "landed"] as const) {
      const r = nextSettlement(s, e);
      if (!r.ok) throw new Error(r.detail);
      s = r.value;
    }
    expect(s).toBe("settled");
  });
  it("lets a failed settlement (nothing moved) be signed again, and a settled one never", () => {
    expect(nextSettlement("failed", "dealer_signed")).toEqual({ ok: true, value: "signed" });
    expect(settlementEventsFrom("settled")).toEqual([]);
  });
});
