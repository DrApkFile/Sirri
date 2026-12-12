import { describe, expect, it } from "vitest";
import { checkBuyBar, BUY_BAR } from "./buyBar";
import { bandOf, researchScore } from "./researchScore";

const NOW = 1_800_000_000;
const good = checkBuyBar({ price: { usd: 1, pricedAtSec: NOW }, mainPoolUsd: 500_000, holders: 5_000, freezeAuthority: "no", mintAuthority: "no", top10Pct: 20 }, BUY_BAR, NOW);
const warnMint = checkBuyBar({ price: { usd: 1, pricedAtSec: NOW }, mainPoolUsd: 500_000, holders: 5_000, freezeAuthority: "no", mintAuthority: "yes", top10Pct: 20 }, BUY_BAR, NOW);
const empty = checkBuyBar({ price: undefined, mainPoolUsd: undefined, holders: undefined, freezeAuthority: "unknown", mintAuthority: "unknown", top10Pct: undefined }, BUY_BAR, NOW);

describe("research score", () => {
  it("is half GT Score, half Sirri's bar", () => {
    const s = researchScore(80, good);
    expect(s.barScore).toBe(100);
    expect(s.score).toBe(90);
    expect(s.band).toBe("healthy");
  });
  it("counts a warning as half a pass", () => {
    const s = researchScore(60, warnMint);
    expect(s.barPassed).toBe(5);
    expect(s.barWarned).toBe(1);
    expect(s.barScore).toBe(92);
    expect(s.score).toBe(Math.round(30 + (5.5 / 6) * 50));
  });
  it("gives no score without a GT Score, never a guess", () => {
    for (const gt of [undefined, null, Number.NaN, -1, 101]) {
      const s = researchScore(gt, good);
      expect(s.score).toBeUndefined();
      expect(s.band).toBeUndefined();
      expect(s.barScore).toBe(100);
    }
  });
  it("scores missing data as failed checks", () => {
    const s = researchScore(90, empty);
    expect(s.barPassed).toBe(0);
    expect(s.barWarned).toBe(1);
    expect(s.score).toBe(Math.round(45 + (0.5 / 6) * 50));
    expect(s.band).toBe("red");
  });
  it("uses CoinGecko's thresholds for its words", () => {
    expect(bandOf(75)).toBe("healthy");
    expect(bandOf(74)).toBe("mixed");
    expect(bandOf(51)).toBe("mixed");
    expect(bandOf(50)).toBe("red");
  });
});
