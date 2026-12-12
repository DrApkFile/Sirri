import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUY_BAR, checkBuyBar } from "@/core/buyBar";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SOL = "So11111111111111111111111111111111111111112";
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
    expect(calls[0]).toBe("/onchain/networks/solana/trending_pools?include=base_token%2Cquote_token&duration=24h&page=1");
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
  it("refuses pages outside 1-10", async () => {
    const { feedPage } = await import("./feedServer");
    expect((await feedPage(0)).ok).toBe(false);
    expect((await feedPage(11)).ok).toBe(false);
  });
});
