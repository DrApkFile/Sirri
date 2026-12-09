import { describe, expect, it } from "vitest";
import { shortReason, TOAST_MAX_CHARS } from "./toastText";

describe("toast text", () => {
  it("keeps a short message as it is, on one line", () => {
    expect(shortReason("  Invite link\n copied ")).toBe("Invite link copied");
  });

  it("cuts a long reason to the limit with an ellipsis", () => {
    const out = shortReason("x".repeat(500));
    expect([...out].length).toBe(TOAST_MAX_CHARS);
    expect(out.endsWith("…")).toBe(true);
  });
});
