import { describe, expect, it } from "vitest";
import { BUY_USD, checkClubFunds, DEMO_CLUBS, estimateCost, nextStep, planSteps, priceVerdict, seedDay, thresholdOf, votersToEnd, WALLETS, type ClubPlan, type WalletName } from "../../scripts/lib/seedDemo/plan";

const SOL_59 = 59_000_000n; // micro-USD per SOL
const rent = (members: number) => 2_000_000n + BigInt(members) * 300_000n;

describe("seed:demo plan", () => {
  it("has five clubs of 2 to 4 members, each created by the operator, with different themes", () => {
    expect(DEMO_CLUBS).toHaveLength(5);
    expect(new Set(DEMO_CLUBS.map((c) => c.theme)).size).toBe(5);
    for (const c of DEMO_CLUBS) {
      expect(c.members.length).toBeGreaterThanOrEqual(2);
      expect(c.members.length).toBeLessThanOrEqual(4);
      expect(c.members[0]).toBe("operator");
      expect(new Set(c.members).size).toBe(c.members.length);
      expect(c.buys.length).toBeGreaterThanOrEqual(1);
      expect(c.buys.length).toBeLessThanOrEqual(2);
    }
    expect(DEMO_CLUBS.filter((c) => c.cashOut !== undefined)).toHaveLength(1);
  });

  it("contributions are 0.01 to 0.02 SOL, and only members contribute", () => {
    for (const c of DEMO_CLUBS) {
      for (const [who, lamports] of Object.entries(c.contributions)) {
        expect(c.members).toContain(who);
        expect(lamports).toBeGreaterThanOrEqual(10_000_000n);
        expect(lamports).toBeLessThanOrEqual(20_000_000n);
      }
    }
  });

  it("step ids are unique, so the resume state can't confuse two steps", () => {
    const steps = planSteps(DEMO_CLUBS, 1);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
  });

  it("within a club, setup comes first, a share is recorded after its payment, and a buy is attached, approved and completed in order", () => {
    const steps = planSteps(DEMO_CLUBS, 3);
    const at = (id: string) => steps.findIndex((s) => s.id === id);
    for (const c of DEMO_CLUBS) {
      expect(at(`${c.id}:create`)).toBeLessThan(at(`${c.id}:setup-propose`));
      expect(at(`${c.id}:setup-propose`)).toBeLessThan(at(`${c.id}:setup-execute`));
      for (const m of Object.keys(c.contributions)) {
        expect(at(`${c.id}:setup-execute`)).toBeLessThan(at(`${c.id}:pay:${m}`));
        expect(at(`${c.id}:pay:${m}`)).toBeLessThan(at(`${c.id}:record:${m}`));
        expect(at(`${c.id}:record:${m}`)).toBeLessThan(at(`${c.id}:buy-propose:1`));
      }
      c.buys.forEach((_, i) => {
        const n = i + 1;
        expect(at(`${c.id}:buy-propose:${n}`)).toBeLessThan(at(`${c.id}:buy-attach:${n}`));
        expect(at(`${c.id}:buy-attach:${n}`)).toBeLessThan(at(`${c.id}:buy-complete:${n}`));
      });
    }
  });

  it("runs a buy and a cash-out as one unit: no other club's step comes between their first and last step", () => {
    for (const days of [1, 3]) {
      const steps = planSteps(DEMO_CLUBS, days);
      for (const c of DEMO_CLUBS) {
        const units = [...c.buys.map((_, i) => [`${c.id}:buy-propose:${i + 1}`, `${c.id}:buy-complete:${i + 1}`]), ...(c.cashOut ? [[`${c.id}:cashout-propose`, `${c.id}:cashout-pay`]] : [])];
        for (const [from, to] of units) {
          const a = steps.findIndex((s) => s.id === from);
          const b = steps.findIndex((s) => s.id === to);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(steps.slice(a, b + 1).every((s) => s.club === c.id)).toBe(true);
        }
      }
    }
  });

  it("asks for exactly threshold − 1 extra approvals on every vote, never from the proposer", () => {
    const steps = planSteps(DEMO_CLUBS, 1);
    for (const c of DEMO_CLUBS) {
      const need = thresholdOf(c.members.length) - 1;
      expect(steps.filter((s) => s.club === c.id && s.kind === "setup-approve")).toHaveLength(need);
      c.buys.forEach((b, i) => {
        const approvals = steps.filter((s) => s.club === c.id && s.kind === "buy-approve" && s.n === i + 1);
        expect(approvals).toHaveLength(need);
        expect(approvals.map((s) => s.actor)).not.toContain(b.by);
      });
    }
  });

  it("--days spreads the steps: setup on day 0, first buys on day 1, cash-out on day 2; one day puts all on day 0", () => {
    const three = planSteps(DEMO_CLUBS, 3);
    expect(three.find((s) => s.id === "c1:create")?.day).toBe(0);
    expect(three.find((s) => s.id === "c1:buy-complete:1")?.day).toBe(1);
    expect(three.find((s) => s.id === "c1:cashout-pay")?.day).toBe(2);
    expect(planSteps(DEMO_CLUBS, 1).every((s) => s.day === 0)).toBe(true);
    expect(() => planSteps(DEMO_CLUBS, 0)).toThrow();
  });

  it("resumes at the first step not done, never repeats a done one, and waits for a later day", () => {
    const steps = planSteps(DEMO_CLUBS, 3);
    const done = new Set(steps.slice(0, 5).map((s) => s.id));
    expect(nextStep(steps, done, 0)).toEqual(steps[5]);
    const allDay0 = new Set(steps.filter((s) => s.day === 0).map((s) => s.id));
    expect(nextStep(steps, allDay0, 0)).toBe("wait");
    const next = nextStep(steps, allDay0, 1);
    expect(next).not.toBe("wait");
    expect(typeof next === "object" && next.day).toBe(1);
    expect(nextStep(steps, new Set(steps.map((s) => s.id)), 9)).toBe("finished");
  });

  it("counts seed days by UTC date", () => {
    const start = Date.UTC(2026, 11, 9, 23, 0) / 1000;
    expect(seedDay(start, start + 3_000)).toBe(0);
    expect(seedDay(start, start + 4_000)).toBe(1);
  });

  it("the estimate covers every wallet's contributions, rent and fees, and the dealer's units per buy", () => {
    const est = estimateCost(DEMO_CLUBS, rent, 1_400n);
    const contributed = DEMO_CLUBS.reduce((a, c) => a + Object.values(c.contributions).reduce((x, y) => x + (y ?? 0n), 0n), 0n);
    expect(est.contributions).toBe(contributed);
    expect(est.total).toBeGreaterThan(contributed);
    expect(est.total).toBe(WALLETS.reduce((a, w) => a + est.perWallet[w] + 5_000n, 0n));
    const buys = DEMO_CLUBS.reduce((a, c) => a + c.buys.length, 0);
    expect(est.dealerUnits).toBe(1_400n * BigInt(buys));
    expect(est.perWallet.operator).toBeGreaterThan(5n * 5_000_000n); // funds five vaults
  });

  it("refuses a club whose money can't cover its buys (and a cash-out's room) at today's SOL price", () => {
    for (const c of DEMO_CLUBS) expect(checkClubFunds(c, SOL_59, 50n)).toEqual({ ok: true });
    const poor: ClubPlan = { ...DEMO_CLUBS[0]!, contributions: { operator: 10_000_000n, ana: 10_000_000n }, buys: [{ by: "ana", completeBy: "operator" }, { by: "ana", completeBy: "operator" }] };
    expect(checkClubFunds(poor, SOL_59, 50n).ok).toBe(false);
    expect(BUY_USD).toBe("1");
  });

  it("12 Dec day 2 resumes: after all five proposals and two attaches, the next step is club 1's approval, and each buy then runs to completion", () => {
    const steps = planSteps(DEMO_CLUBS, 3);
    const day0 = steps.filter((s) => s.day === 0).map((s) => s.id);
    const done = new Set([...day0, ...DEMO_CLUBS.map((c) => `${c.id}:buy-propose:1`), "c1:buy-attach:1", "c2:buy-attach:1"]);
    const next = nextStep(steps, done, 1);
    expect(next !== "wait" && next !== "finished" && next.id.startsWith("c1:buy-approve:1:")).toBe(true);
    const open = steps.filter((s) => s.day === 1 && !done.has(s.id)).map((s) => s.id);
    expect(open.indexOf("c1:buy-complete:1")).toBeLessThan(open.indexOf("c2:buy-approve:1:chidi") === -1 ? open.findIndex((id) => id.startsWith("c2:")) : open.indexOf("c2:buy-approve:1:chidi"));
    expect(open.indexOf("c3:buy-attach:1")).toBeGreaterThan(open.indexOf("c2:buy-complete:1"));
  });

  it("judges a buy's price: attached with enough window left, a kept quote still fresh to attach, or stale", () => {
    const base = { windowSec: 1800, minLeftSec: 900, quoteMinLeftSec: 20 };
    expect(priceVerdict({ ...base, boundAtSec: 1000, quoteExpiresAtSec: undefined, nowSec: 1000 + 600 })).toEqual({ kind: "ok" });
    expect(priceVerdict({ ...base, boundAtSec: 1000, quoteExpiresAtSec: undefined, nowSec: 1000 + 901 }).kind).toBe("stale");
    // 12 Dec: c1 attached at 03:33, approval reached at 04:10, 37 minutes later.
    expect(priceVerdict({ ...base, boundAtSec: 0, quoteExpiresAtSec: undefined, nowSec: 37 * 60 })).toEqual({ kind: "stale", why: "its price was attached 37 min ago and holds 30 min" });
    expect(priceVerdict({ ...base, boundAtSec: undefined, quoteExpiresAtSec: 300, nowSec: 100 })).toEqual({ kind: "attach" });
    // 12 Dec: c3's quote, 6.5 minutes old (it lives 5).
    expect(priceVerdict({ ...base, boundAtSec: undefined, quoteExpiresAtSec: 300, nowSec: 390 })).toEqual({ kind: "stale", why: "its price expired before it was attached" });
    expect(priceVerdict({ ...base, boundAtSec: undefined, quoteExpiresAtSec: 300, nowSec: 290 }).kind).toBe("stale");
    expect(priceVerdict({ ...base, boundAtSec: undefined, quoteExpiresAtSec: undefined, nowSec: 0 }).kind).toBe("stale");
  });

  it("ends a stale vote with members who haven't approved it, as many as Squads needs", () => {
    const m = (names: WalletName[]) => names.map((name) => ({ name, address: `addr-${name}` }));
    const none = new Set<string>();
    // c3: 4 members, threshold 3, dami proposed and approved: 2 rejections, never dami's.
    expect(votersToEnd({ members: m(["operator", "ana", "chidi", "dami"]), approved: new Set(["addr-dami"]), voted: none, threshold: 3, reject: true })).toEqual(["operator", "ana"]);
    // c5: 2 members, threshold 2: one rejection.
    expect(votersToEnd({ members: m(["operator", "dami"]), approved: new Set(["addr-dami"]), voted: none, threshold: 2, reject: true })).toEqual(["operator"]);
    // Someone already rejected by hand on the Votes tab: only the rest are asked.
    expect(votersToEnd({ members: m(["operator", "ben", "dami"]), approved: new Set(["addr-ben"]), voted: new Set(["addr-operator"]), threshold: 2, reject: true })).toEqual(["dami"]);
    expect(votersToEnd({ members: m(["operator", "ben", "dami"]), approved: new Set(["addr-ben"]), voted: new Set(["addr-operator", "addr-dami"]), threshold: 2, reject: true })).toEqual([]);
    // Not enough members who haven't approved: undefined (a human ends it).
    expect(votersToEnd({ members: m(["operator", "ben", "dami"]), approved: new Set(["addr-ben", "addr-dami"]), voted: none, threshold: 2, reject: true })).toBeUndefined();
    // An approved vote is cancelled by threshold members, approvers included.
    expect(votersToEnd({ members: m(["operator", "ben", "dami"]), approved: new Set(["addr-ben", "addr-dami"]), voted: none, threshold: 2, reject: false })).toEqual(["operator", "ben"]);
  });
});
