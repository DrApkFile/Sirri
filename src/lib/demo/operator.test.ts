import { describe, expect, it } from "vitest";
import { DEMO_OPERATOR, isDemoClub } from "./operator";

describe("demo club label", () => {
  it("is a demo club only when the on-chain members include the Sirri operator", () => {
    expect(isDemoClub([DEMO_OPERATOR, "AtQp5yqJ5w5HGhLKfDBQ4i4j5ZN8Tf4Rk9FmJQoYDqKq"])).toBe(true);
    expect(isDemoClub(["AtQp5yqJ5w5HGhLKfDBQ4i4j5ZN8Tf4Rk9FmJQoYDqKq"])).toBe(false);
    expect(isDemoClub([])).toBe(false);
  });
  it("names a real base58 address (never a placeholder)", () => {
    expect(DEMO_OPERATOR).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });
});
