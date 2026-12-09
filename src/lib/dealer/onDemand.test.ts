import { afterEach, describe, expect, it } from "vitest";
import { MIRROR_LIMITS, decideClaim, inventoryUnits, mirrorAssetOf, mirrorSymbol, rateCheck, type MirrorRecord, type MirrorRegistry } from "./onDemand";
import { TEST_MIRRORS, allMirrors, mirrorByMainnetMint, mirrorByMint, mirrorSeed, registerOnDemand } from "./inventory";

const NOW = 1_796_800_000;
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

const rec = (mainnetMint: string, claimedAtSec: number, status: MirrorRecord["status"] = "ready"): MirrorRecord => ({
  mainnetMint,
  devnetMint: `dev${mainnetMint.slice(3)}`,
  seed: `od-${mainnetMint.slice(0, 29)}`,
  symbol: "tWIF",
  name: "dogwifhat",
  decimals: 6,
  coingeckoId: "dogwifcoin",
  status,
  claimedAtSec,
  signatures: {},
});
const registry = (...records: MirrorRecord[]): MirrorRegistry => ({ mirrors: Object.fromEntries(records.map((r) => [r.mainnetMint, r])) });

afterEach(() => registerOnDemand([]));

describe("on-demand test mirrors (D13)", () => {
  it("hands back the existing mirror instead of making a second one", () => {
    const d = decideClaim(registry(rec(WIF, NOW - 50_000)), WIF, NOW, MIRROR_LIMITS);
    expect(d.kind).toBe("ready");
  });
  it("waits on a mirror being made, and takes over a claim that timed out", () => {
    const making = registry(rec(WIF, NOW - 60, "creating"));
    expect(decideClaim(making, WIF, NOW, MIRROR_LIMITS)).toEqual({ kind: "busy", sinceSec: NOW - 60 });
    const stale = registry(rec(WIF, NOW - MIRROR_LIMITS.claimTimeoutSec, "creating"));
    expect(decideClaim(stale, WIF, NOW, MIRROR_LIMITS).kind).toBe("claim");
  });
  it("rate-limits new mirrors per hour and per day, counting ones still being made", () => {
    const hour = registry(rec("A".repeat(32), NOW - 100), rec("B".repeat(32), NOW - 200, "creating"), rec("C".repeat(32), NOW - 3_000));
    const d = decideClaim(hour, WIF, NOW, MIRROR_LIMITS);
    expect(d).toEqual({ kind: "rate_limited", check: { ok: false, window: "hour", retryAfterSec: 600 } });
    const day = registry(...Array.from({ length: 10 }, (_, i) => rec(String.fromCharCode(65 + i).repeat(32), NOW - 4_000 - i * 1_000)));
    expect(rateCheck(day, NOW, MIRROR_LIMITS)).toEqual({ ok: false, window: "day", retryAfterSec: 86_400 - 13_000 });
    expect(rateCheck(registry(rec("A".repeat(32), NOW - 86_400)), NOW, MIRROR_LIMITS)).toEqual({ ok: true });
  });
  it("stocks about $50,000 of the real token, in BigInt, rounded down", () => {
    expect(inventoryUnits({ mantissa: 42n, exponent: 2 }, 6, MIRROR_LIMITS)).toBe(119_047_619_047n);
    expect(inventoryUnits({ mantissa: 1n, exponent: 9 }, 9, MIRROR_LIMITS)).toBe(2n ** 62n);
  });
  it("labels the mirror as a test mirror of the real token, with a clean symbol", () => {
    expect(mirrorSymbol("$WIF")).toBe("tWIF");
    expect(mirrorSymbol("<script>")).toBe("tscript");
    expect(mirrorSymbol("$$$")).toBe("tTOKEN");
    const asset = mirrorAssetOf(rec(WIF, NOW));
    expect(asset.name).toBe("dogwifhat (WIF), test mirror");
    expect(asset.pricedBy).toEqual({ kind: "solana_mint", mainnetMint: WIF });
    expect(asset.onDemand).toBe(true);
    expect(mirrorSeed(asset)).toBeUndefined(); // never made by the fixed-mirror script
  });
  it("adds loaded mirrors to the inventory, never over a fixed one", () => {
    const asset = mirrorAssetOf(rec(WIF, NOW));
    const clash = { ...mirrorAssetOf(rec("Z".repeat(32), NOW)), devnetMint: TEST_MIRRORS[0]!.devnetMint };
    registerOnDemand([asset, clash]);
    expect(allMirrors()).toHaveLength(TEST_MIRRORS.length + 1);
    expect(mirrorByMainnetMint(WIF)).toEqual(asset);
    expect(mirrorByMint(TEST_MIRRORS[0]!.devnetMint)).toEqual(TEST_MIRRORS[0]);
  });
});
