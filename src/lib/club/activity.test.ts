import { describe, expect, it } from "vitest";
import { clubFeed, type VoteEvent } from "@/lib/club/activity";

const ev = (index: bigint, status: string, atSec: number | null, club = "C1"): VoteEvent => ({ club, clubName: `Club ${club}`, index, status, atSec });

describe("club activity feed", () => {
  it("lists votes newest first in plain words", () => {
    const feed = clubFeed([ev(1n, "Executed", 1_000), ev(2n, "Active", 5_000, "C2"), ev(3n, "Approved", 3_000)], 5_030);
    expect(feed.map((f) => f.text)).toEqual(["Vote #2 is open for votes", "Vote #3 was approved", "Vote #1 was completed"]);
    expect(feed[0]).toMatchObject({ clubName: "Club C2", when: "just now", open: true });
    expect(feed[1]?.open).toBe(false);
  });

  it("puts a vote with no time last and shows its time as —", () => {
    const feed = clubFeed([ev(4n, "Executing", null), ev(1n, "Executed", 100)], 200);
    expect(feed.map((f) => f.text)).toEqual(["Vote #1 was completed", "Vote #4 is being completed"]);
    expect(feed[1]?.when).toBe("—");
  });

  it("names who created the vote: their display name, else what nameOf gives", () => {
    const feed = clubFeed([{ ...ev(2n, "Active", 10), creator: "ANA" }, ev(1n, "Executed", 5)], 20, 30, (_c, a) => (a === "ANA" ? "Ana" : a));
    expect(feed.map((f) => f.text)).toEqual(["Vote #2 by Ana is open for votes", "Vote #1 was completed"]);
  });

  it("leaves out unknown statuses and index 0 rather than guessing", () => {
    expect(clubFeed([ev(1n, "Mystery", 10), ev(0n, "Executed", 10)], 20)).toEqual([]);
  });

  it("never starts a row blank: a club saved without a name shows its short address", () => {
    const club = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
    const feed = clubFeed([{ ...ev(1n, "Executed", 10, club), clubName: " " }], 20);
    expect(feed[0]?.clubName).toBe("Club 4SMq…Z5jw");
    expect(feed[0]?.text).toBe("Vote #1 was completed");
  });
});
