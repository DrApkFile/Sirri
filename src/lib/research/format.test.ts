import { describe, expect, it } from "vitest";
import { compactUsd, pctText, priceText } from "./format";

describe("research figures", () => {
  it("keeps a small price's digits and rounds a big one to cents", () => {
    expect(priceText("0.0004123456")).toBe("$0.0004123");
    expect(priceText("1234.5678")).toBe("$1,234.57");
  });
  it("shows a missing figure as a dash, never zero", () => {
    expect(priceText(null)).toBe("—");
    expect(compactUsd("abc")).toBe("—");
    expect(pctText(undefined)).toBe("—");
  });
  it("writes moves with a sign", () => {
    expect(pctText(12.345)).toBe("+12.3%");
    expect(pctText(-4)).toBe("−4.0%");
  });
  it("compacts totals", () => {
    expect(compactUsd("12400000")).toBe("$12.4M");
  });
});
