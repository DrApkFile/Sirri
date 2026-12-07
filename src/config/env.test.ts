import { describe, expect, it } from "vitest";
import { readServerEnv } from "./env";

const ok = {
  NEXT_PUBLIC_SOLANA_RINGS_NETWORK: "devnet",
  COINGECKO_PLAN: "demo",
  DEALER_SPREAD_BPS: "50",
  QUOTE_TTL_SEC: "60",
  PRICE_MAX_AGE_SEC: "300",
};

describe("server settings", () => {
  it("accepts a complete .env and treats blank optional keys as missing", () => {
    const r = readServerEnv({ ...ok, COINGECKO_API_KEY: "  " });
    expect(r.ok && r.value.COINGECKO_API_KEY).toBe(undefined);
  });
  it("names every bad variable and never echoes a value", () => {
    const r = readServerEnv({ ...ok, COINGECKO_PLAN: "Demo", DEALER_QUOTE_SECRET: "not-hex-secret-value" });
    expect(r).toMatchObject({ ok: false, code: "CONFIG_MISSING" });
    if (r.ok) return;
    expect(r.detail).toContain("COINGECKO_PLAN");
    expect(r.detail).toContain("DEALER_QUOTE_SECRET");
    expect(r.detail).not.toContain("not-hex-secret-value");
  });
});
