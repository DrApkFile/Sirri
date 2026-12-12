import { beforeEach, describe, expect, it, vi } from "vitest";

const reads: string[][] = [];
let onChain: string[] = ["ALICE"];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/community/chain", () => ({
  serverConnection: () => ({}),
  multisigMembers: async () => {
    reads.push([...onChain]);
    return [...onChain];
  },
}));

describe("chat members cache", () => {
  beforeEach(() => {
    reads.length = 0;
    onChain = ["ALICE"];
    vi.useRealTimers();
  });
  it("serves a member from the cache, and re-reads the chain for a wallet that was just voted in", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { cachedMembers } = await import("./members");
    expect(await cachedMembers("CLUB1", "ALICE")).toEqual(["ALICE"]);
    expect(await cachedMembers("CLUB1", "ALICE")).toEqual(["ALICE"]);
    expect(reads.length).toBe(1);
    onChain = ["ALICE", "BOB"]; // the add-member vote ran
    vi.setSystemTime(1_006_000);
    expect(await cachedMembers("CLUB1", "BOB")).toEqual(["ALICE", "BOB"]);
    expect(reads.length).toBe(2);
  });
  it("re-checks a missing wallet at most every 5 seconds per club", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000);
    const { cachedMembers } = await import("./members");
    await cachedMembers("CLUB2", "ALICE");
    await cachedMembers("CLUB2", "MALLORY");
    await cachedMembers("CLUB2", "MALLORY");
    expect(reads.length).toBe(1);
    vi.setSystemTime(2_005_001);
    expect(await cachedMembers("CLUB2", "MALLORY")).toEqual(["ALICE"]);
    expect(reads.length).toBe(2);
  });
});
