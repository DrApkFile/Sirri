import { describe, expect, it } from "vitest";
import { weekMove } from "./week";

const day = 86_400;
describe("research: 7-day move", () => {
  it("compares the newest close with the close 7 days before", () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ atSec: 1_000_000 + i * day, value: 100 + i * 10 }));
    // newest = day 9 (190); 7 days before = day 2 (120)
    expect(weekMove(points)).toBeCloseTo(((190 - 120) / 120) * 100, 6);
  });
  it("gives nothing when the history is shorter than a week", () => {
    const points = Array.from({ length: 5 }, (_, i) => ({ atSec: 1_000_000 + i * day, value: 1 }));
    expect(weekMove(points)).toBeUndefined();
    expect(weekMove(undefined)).toBeUndefined();
  });
});
