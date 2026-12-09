import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { TEST_MIRRORS, mirrorByMint } from "./inventory";

describe("test mirror inventory", () => {
  it("keeps tSPYx first: the demo seed buys the first mirror", () => {
    expect(TEST_MIRRORS[0]?.symbol).toBe("tSPYx");
  });

  it("labels every mirror a test mirror and names its real token", () => {
    for (const m of TEST_MIRRORS) {
      expect(m.name).toMatch(/, test mirror$/);
      expect(m.realName.length).toBeGreaterThan(0);
    }
  });

  it("gives each mirror its own symbol, devnet mint, mainnet mint and CoinGecko id", () => {
    for (const key of [(m: (typeof TEST_MIRRORS)[number]) => m.symbol, (m: (typeof TEST_MIRRORS)[number]) => m.devnetMint, (m: (typeof TEST_MIRRORS)[number]) => m.pricedBy.mainnetMint, (m: (typeof TEST_MIRRORS)[number]) => m.coingeckoId]) {
      expect(new Set(TEST_MIRRORS.map(key)).size).toBe(TEST_MIRRORS.length);
    }
  });

  it("uses valid addresses and seeds createWithSeed accepts (32 bytes at most)", () => {
    for (const m of TEST_MIRRORS) {
      expect(() => new PublicKey(m.devnetMint)).not.toThrow();
      expect(() => new PublicKey(m.pricedBy.mainnetMint)).not.toThrow();
      if (m.mintSeed !== undefined) expect(new TextEncoder().encode(m.mintSeed).length).toBeLessThanOrEqual(32);
    }
  });

  it("finds a mirror by its devnet mint and nothing for an unknown mint", () => {
    for (const m of TEST_MIRRORS) expect(mirrorByMint(m.devnetMint)).toBe(m);
    expect(mirrorByMint("So11111111111111111111111111111111111111112")).toBeUndefined();
  });
});
