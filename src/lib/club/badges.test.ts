import { describe, expect, it } from "vitest";
import { badgeText, unreadMessages, unseenOpenVotes, voteKey } from "./badges";

const vote = (index: bigint, status: string) => ({ club: "C", clubName: "c", index, status, atSec: 1 });
const msg = (id: number, sender: string, kind: "text" | "name" | "unreadable" = "text") => ({ id, sender, kind });

describe("task 16: tab badges", () => {
  it("16: counts open votes not yet seen on the Activity tab", () => {
    const events = [vote(1n, "Executed"), vote(2n, "Active"), vote(3n, "Active"), vote(0n, "Active")];
    expect(unseenOpenVotes(events, new Set())).toEqual(["C-2", "C-3"]);
    expect(unseenOpenVotes(events, new Set([voteKey(vote(2n, "Active"))]))).toEqual(["C-3"]);
  });
  it("16: counts other members' messages after the last one seen", () => {
    expect(unreadMessages([msg(1, "A"), msg(2, "B"), msg(3, "A")], 1, "A")).toBe(1);
    expect(unreadMessages([msg(1, "A")], 0, undefined)).toBe(1);
    expect(unreadMessages([msg(1, "B", "name"), msg(2, "B", "unreadable")], 0, "A")).toBe(1); // a name change isn't a message
  });
  it("16: badge text", () => {
    expect(badgeText(0)).toBeUndefined();
    expect(badgeText(3)).toBe("3");
    expect(badgeText(12)).toBe("9+");
  });
});
