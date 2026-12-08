// The club page's pulse must change on every vote event and every new share record, and not otherwise.
import { describe, expect, it } from "vitest";
import { pulseKey, watchedIndexes, type VoteState } from "./pulse";

const vote = (index: bigint, status: string, approved = 1, rejected = 0, cancelled = 0): VoteState => ({ index, status, approved, rejected, cancelled });
const base = [vote(3n, "Active"), vote(2n, "Executed", 2)];

describe("club pulse", () => {
  it("is the same for the same club state, whatever order the votes were read in", () => {
    expect(pulseKey(3n, base, 2)).toBe(pulseKey(3n, [...base].reverse(), 2));
  });
  it("changes when a vote is created, approved, cancelled or executed", () => {
    const before = pulseKey(3n, base, 2);
    expect(pulseKey(4n, [vote(4n, "Active"), ...base], 2)).not.toBe(before);
    expect(pulseKey(3n, [vote(3n, "Approved", 2), base[1] as VoteState], 2)).not.toBe(before);
    expect(pulseKey(3n, [vote(3n, "Active", 1, 0, 1), base[1] as VoteState], 2)).not.toBe(before);
    expect(pulseKey(3n, [vote(3n, "Rejected", 1, 1), base[1] as VoteState], 2)).not.toBe(before);
    expect(pulseKey(3n, [vote(3n, "Executed", 2), base[1] as VoteState], 2)).not.toBe(before);
  });
  it("changes when a share is recorded", () => {
    expect(pulseKey(3n, base, 3)).not.toBe(pulseKey(3n, base, 2));
  });
  it("watches the newest votes only, and never index 0", () => {
    expect(watchedIndexes(3n)).toEqual([3n, 2n, 1n]);
    expect(watchedIndexes(0n)).toEqual([]);
    expect(watchedIndexes(25n, 10n)).toEqual([25n, 24n, 23n, 22n, 21n, 20n, 19n, 18n, 17n, 16n]);
  });
});
