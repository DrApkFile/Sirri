import { describe, expect, it } from "vitest";
import { communityTabQuery, parseCommunityTab } from "./tabs";

describe("community tabs", () => {
  it("reads the tab from the URL, Discover when missing or unknown", () => {
    expect(parseCommunityTab("themes")).toBe("themes");
    expect(parseCommunityTab("exposure")).toBe("exposure");
    expect(parseCommunityTab(null)).toBe("discover");
    expect(parseCommunityTab("admin")).toBe("discover");
  });
  it("writes the tab into the query, keeping other parameters", () => {
    expect(communityTabQuery("", "following")).toBe("tab=following");
    expect(communityTabQuery("tab=themes&x=1", "discover")).toBe("x=1");
    expect(communityTabQuery("x=1", "themes")).toBe("x=1&tab=themes");
  });
});
