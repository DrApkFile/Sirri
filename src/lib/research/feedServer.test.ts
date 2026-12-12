import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUY_BAR, checkBuyBar } from "@/core/buyBar";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SOL = "So11111111111111111111111111111111111111112";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const NOW = Math.floor(Date.now() / 1000);

const calls: string[] = [];
const pool = (address: string, base: string) => ({
  type: "pool",
  attributes: { name: "X / SOL", address, base_token_price_usd: "1.5", quote_token_price_usd: "140", market_cap_usd: "1000000", volume_usd: { h24: "500000" }, price_change_percentage: { h24: "4.5" } },
  relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${SOL}` } } },
});
const token = (address: string, symbol: string) => ({ id: `solana_${address}`, type: "token", attributes: { address, symbol, name: symbol } });

vi.mock("@/lib/coingecko/client", () => ({
  cgRequest: async (path: string, q: URLSearchParams) => {
    calls.push(`${path}?${q.toString()}`);
    const page = q.get("page");
    const body = page === "1" ? { data: [pool("P1", WIF)], included: [token(WIF, "WIF"), token(SOL, "SOL")] } : { data: [pool("P2", WIF), pool("P3", BONK)], included: [token(WIF, "WIF"), token(BONK, "BONK"), token(SOL, "SOL")] };
    return { ok: true, value: { status: 200, body: JSON.stringify(body) } };
  },
}));
vi.mock("@/lib/dealer/barServer", () => ({
  barForToken: async (mint: string) =>
    mint === BONK
      ? { ok: false, code: "CG_UPSTREAM", detail: "down" }
      : {
          ok: true,
          value: {
            bar: checkBuyBar({ price: { usd: 1.5, pricedAtSec: NOW }, mainPoolUsd: 900_000, holders: 50_000, freezeAuthority: "no", mintAuthority: "no", top10Pct: 30 }, BUY_BAR, NOW),
            gtScore: 80,
            info: { holders: 50_000, top10Pct: 30 },
            identity: mint === JUP ? { name: "Jupiter", symbol: "JUP", decimals: 6, coingeckoId: "jupiter" } : undefined,
            pools: mint === JUP ? { priceUsd: "0.9", totalReserveUsd: "4000000", topPool: { name: "JUP / SOL", address: "PJ", priceUsd: "0.9", reserveUsd: "3000000", h1: undefined, h24: { buys: 10, sells: 5, buyers: undefined, sellers: undefined } } } : undefined,
          },
        },
}));

describe("research feed (server)", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  it("reads CoinGecko's trending Solana pools and scores each token", async () => {
    const { feedPage } = await import("./feedServer");
    const r = await feedPage(1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(calls[0]).toBe("/onchain/networks/solana/trending_pools?include=base_token%2Cquote_token&duration=1h&page=1");
    const wif = r.value.cards[0]!;
    expect(wif).toMatchObject({ mint: WIF, holders: 50_000, top10Pct: 30 });
    expect(wif.score?.score).toBe(90);
    expect(wif.bar?.pass).toBe(true);
  });
  it("shows a token once across pages, and a token whose bar can't be read gets no score", async () => {
    const { feedPage } = await import("./feedServer");
    await feedPage(1);
    const r = await feedPage(2);
    if (!r.ok) throw new Error(r.detail);
    expect(r.value.cards.map((c) => c.mint)).toEqual([BONK]);
    expect(r.value.cards[0]).toMatchObject({ score: null, bar: null, holders: null });
  });
  it("reads the window the member picked and keeps each window's pages apart", async () => {
    const { feedPage } = await import("./feedServer");
    const r = await feedPage(1, "24h");
    if (!r.ok) throw new Error(r.detail);
    expect(r.value.window).toBe("24h");
    expect(calls).toContain("/onchain/networks/solana/trending_pools?include=base_token%2Cquote_token&duration=24h&page=1");
    const again = await feedPage(2, "6h");
    if (!again.ok) throw new Error(again.detail);
    // no 6h page 1 was read, so WIF has not been shown in that window yet
    expect(again.value.cards.map((c) => c.mint)).toEqual([WIF, BONK]);
  });
  it("refuses a window CoinGecko doesn't rank by", async () => {
    const { feedPage } = await import("./feedServer");
    expect((await feedPage(1, "12h" as never)).ok).toBe(false);
  });
  it("opens a shared token's card: the trending card when it's cached, else one built from the bar read", async () => {
    const { feedPage, tokenCard } = await import("./feedServer");
    await feedPage(1);
    const cached = await tokenCard(WIF);
    if (!cached.ok) throw new Error(cached.detail);
    expect(cached.value.trending).toBe(true);
    expect(cached.value.card).toMatchObject({ mint: WIF, symbol: "WIF", marketCapUsd: "1000000" });
    const built = await tokenCard(JUP);
    if (!built.ok) throw new Error(built.detail);
    // no longer trending: it still opens, labelled; what the bar read doesn't carry stays null ("—")
    expect(built.value.trending).toBe(false);
    expect(built.value.card).toMatchObject({ mint: JUP, symbol: "JUP", name: "Jupiter", priceUsd: "0.9", poolReserveUsd: "3000000", buys24h: 10, marketCapUsd: null, change24hPct: null, volume24hUsd: null });
    expect(built.value.card.score?.score).toBe(90);
  });
  it("refuses a shared token that isn't a mint, or that CoinGecko has no details for", async () => {
    const { tokenCard } = await import("./feedServer");
    expect((await tokenCard("not-a-mint")).ok).toBe(false);
    expect((await tokenCard("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).ok).toBe(false);
  });
  it("refuses pages outside 1-10", async () => {
    const { feedPage } = await import("./feedServer");
    expect((await feedPage(0)).ok).toBe(false);
    expect((await feedPage(11)).ok).toBe(false);
  });
});
