import { describe, expect, it } from "vitest";
import { parseClubTab, tabQuery } from "./tabs";

describe("club page tabs in the URL", () => {
  it("opens the tab a deep link names", () => {
    expect(parseClubTab("votes")).toBe("votes");
    expect(parseClubTab("chat")).toBe("chat");
    expect(parseClubTab("members")).toBe("members");
  });

  it("treats a missing or unknown tab as Home", () => {
    expect(parseClubTab(null)).toBe("home");
    expect(parseClubTab("")).toBe("home");
    expect(parseClubTab("club")).toBe("home");
    expect(parseClubTab("VOTES")).toBe("home");
  });

  it("keeps other query parameters when switching, and drops tab for Home", () => {
    expect(tabQuery("x=1", "votes")).toBe("x=1&tab=votes");
    expect(tabQuery("tab=votes&x=1", "home")).toBe("x=1");
    expect(tabQuery("", "home")).toBe("");
  });
});
