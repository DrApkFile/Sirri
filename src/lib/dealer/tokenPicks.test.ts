import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { BUY_BAR, XSTOCK_BAR, checkBuyBar } from "@/core/buyBar";
import { TEST_MIRRORS, type MirrorAsset } from "./inventory";
import { TOKEN_PICKS, barLimitsFor, choosePicks, firstOnSale, mirrorKind, pickerGroups, standingOf, themesOf } from "./tokenPicks";

const NOW = 1_796_000_000;
const tokenMirror = (mainnetMint: string, symbol: string): MirrorAsset => ({
  symbol: `t${symbol}`,
  name: `${symbol} (${symbol}), test mirror`,
  realName: symbol,
  devnetMint: new PublicKey(Buffer.alloc(32, symbol.length + 7)).toBase58(),
  decimals: 6,
  pricedBy: { kind: "solana_mint", mainnetMint },
  coingeckoId: symbol.toLowerCase(),
  onDemand: true,
});
const ray = tokenMirror(TOKEN_PICKS[0]!.mainnetMint, "RAY");
const bonk = tokenMirror(TOKEN_PICKS.find((p) => p.symbol === "BONK")!.mainnetMint, "BONK");

describe("token picks", () => {
  it("are real addresses, one per token, with a DeFi token among them and JUP left out", () => {
    for (const p of TOKEN_PICKS) expect(() => new PublicKey(p.mainnetMint)).not.toThrow();
    expect(new Set(TOKEN_PICKS.map((p) => p.mainnetMint)).size).toBe(TOKEN_PICKS.length);
    expect(TOKEN_PICKS.some((p) => p.defi)).toBe(true);
    expect(TOKEN_PICKS.some((p) => p.symbol === "JUP" || p.mainnetMint === "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN")).toBe(false);
  });

  it("stocks only picks that passed the bar: three, the first DeFi one included", () => {
    const passed = new Set(TOKEN_PICKS.filter((p) => p.symbol !== "RAY").map((p) => p.mainnetMint));
    expect(choosePicks(passed)?.map((p) => p.symbol)).toEqual(["ORCA", "JTO", "DRIFT"]);
    const noDefi = new Set(TOKEN_PICKS.filter((p) => !p.defi).map((p) => p.mainnetMint));
    expect(choosePicks(noDefi)).toBeUndefined(); // no DeFi token passed: nothing is stocked
    expect(choosePicks(new Set([TOKEN_PICKS[0]!.mainnetMint]))).toBeUndefined(); // fewer than three passed
  });

  it("puts a DeFi token in even when it comes after the others in the list", () => {
    const bonkPick = TOKEN_PICKS.find((p) => p.symbol === "BONK")!;
    const wif = TOKEN_PICKS.find((p) => p.symbol === "WIF")!;
    const kmno = TOKEN_PICKS.find((p) => p.symbol === "KMNO")!;
    expect(choosePicks(new Set([bonkPick, wif, kmno].map((p) => p.mainnetMint)))?.map((p) => p.symbol)).toEqual(["KMNO", "BONK", "WIF"]);
  });
});

describe("the Buy sheet's picker", () => {
  it("groups xStocks as Stocks and on-demand mirrors as Tokens", () => {
    expect(TEST_MIRRORS.every((m) => mirrorKind(m) === "stock")).toBe(true);
    expect(mirrorKind(ray)).toBe("token");
    const groups = pickerGroups([...TEST_MIRRORS, ray, bonk], "artificial-intelligence");
    expect(groups.map((g) => g.label)).toEqual(["Stocks", "Tokens"]);
    expect(groups[1]?.mirrors.map((m) => m.symbol)).toEqual(["tRAY", "tBONK"]);
  });

  it("suggests mirrors that fit the club's theme first, each mirror once", () => {
    const defi = pickerGroups([...TEST_MIRRORS, ray, bonk], "decentralized-finance-defi");
    expect(defi[0]).toMatchObject({ label: "Fits your club's theme" });
    expect(defi[0]?.mirrors.map((m) => m.symbol)).toEqual(["tRAY"]);
    expect(defi.flatMap((g) => g.mirrors).length).toBe(TEST_MIRRORS.length + 2);
    const stocks = pickerGroups([...TEST_MIRRORS, ray], "xstocks-ecosystem");
    expect(stocks.map((g) => g.label)).toEqual(["Fits your club's theme", "Tokens"]);
    expect(themesOf(ray)).toContain("solana-ecosystem");
  });

  it("one bar: a mirror is on sale only when it passes; a failure or an unread bar is off sale with the reason", () => {
    const pass = checkBuyBar({ price: { usd: 1, pricedAtSec: NOW }, mainPoolUsd: 200_000, holders: 5_000, freezeAuthority: "no", mintAuthority: "no", top10Pct: 30 }, BUY_BAR, NOW);
    const fail = checkBuyBar({ price: { usd: 1, pricedAtSec: NOW }, mainPoolUsd: 200_000, holders: 5_000, freezeAuthority: "no", mintAuthority: "no", top10Pct: 64.7 }, BUY_BAR, NOW);
    expect(standingOf(pass)).toEqual({ kind: "on-sale" });
    expect(standingOf(fail)).toEqual({ kind: "off-sale", reasons: ["Its 10 largest holders own 64.7%; the bar is 60%."] });
    expect(standingOf(undefined).kind).toBe("off-sale");
  });

  it("selects the first mirror on sale, in group order", () => {
    const groups = pickerGroups([...TEST_MIRRORS, ray], "decentralized-finance-defi");
    expect(firstOnSale(groups, () => ({ kind: "on-sale" }))?.symbol).toBe("tRAY");
    expect(firstOnSale(groups, (m) => (m.symbol === "tTSLAx" ? { kind: "on-sale" } : { kind: "off-sale", reasons: ["x"] }))?.symbol).toBe("tTSLAx");
    expect(firstOnSale(groups, () => ({ kind: "off-sale", reasons: ["x"] }))).toBeUndefined();
  });
});

describe("which bar a token gets (D15)", () => {
  it("gives every fixed xStock mirror the stock bar and every token pick the token bar", () => {
    for (const m of TEST_MIRRORS) expect(barLimitsFor(m.pricedBy.mainnetMint)).toBe(XSTOCK_BAR);
    for (const p of TOKEN_PICKS) expect(barLimitsFor(p.mainnetMint)).toBe(BUY_BAR);
  });
  it("lists only tokenized stocks as fixed mirrors", () => {
    for (const m of TEST_MIRRORS) expect(m.coingeckoId).toMatch(/-xstock$/);
  });
});
