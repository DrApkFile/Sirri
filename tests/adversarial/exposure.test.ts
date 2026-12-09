// "What strangers can see about your wallet": the route looks up only the wallet that signed.
// Real Ed25519 signatures (WebCrypto), CoinGecko mocked.
import bs58 from "bs58";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exposureMessage } from "@/lib/exposure/request";

const fetchMock = vi.fn<typeof fetch>();
const stubEnv = () => {
  vi.stubEnv("NEXT_PUBLIC_SOLANA_RINGS_NETWORK", "devnet");
  vi.stubEnv("COINGECKO_PLAN", "pro");
  vi.stubEnv("COINGECKO_API_KEY", "test-key-not-real");
  vi.stubEnv("DEALER_SPREAD_BPS", "50");
  vi.stubEnv("QUOTE_TTL_SEC", "60");
  vi.stubEnv("PRICE_MAX_AGE_SEC", "300");
};

async function wallet() {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const address = bs58.encode(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
  const sign = async (text: string) => Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, new TextEncoder().encode(text))).toString("base64");
  return { address, sign };
}

const post = async (body: unknown) => {
  const { POST } = await import("@/app/api/exposure/route");
  return POST(new Request("http://localhost/api/exposure", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
};

describe("wallet exposure route", () => {
  beforeAll(async () => {
    stubEnv();
    await import("@/app/api/exposure/route");
    vi.unstubAllEnvs();
  }, 30_000);
  beforeEach(() => {
    stubEnv();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("refuses a typed-in address signed by another wallet, and never asks CoinGecko", async () => {
    const me = await wallet();
    const stranger = await wallet();
    const at = Math.floor(Date.now() / 1000);
    const res = await post({ wallet: stranger.address, issuedAtSec: at, signature: await me.sign(exposureMessage(stranger.address, at)) });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "EXPOSURE_UNSIGNED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a body with extra fields (no second address can ride along)", async () => {
    const me = await wallet();
    const at = Math.floor(Date.now() / 1000);
    const res = await post({ wallet: me.address, address: "Str4nger1111111111111111111111111111111111", issuedAtSec: at, signature: await me.sign(exposureMessage(me.address, at)) });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("looks up exactly the signing wallet on Solana and shows a failed part as missing", async () => {
    const me = await wallet();
    const at = Math.floor(Date.now() / 1000);
    const balances = { data: { attributes: { total_value_usd: "12.5", total_holdings: 1, balances: [{ network: "solana", address: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Solana", balance: "0.2", value_usd: "12.5" }] } } };
    fetchMock.mockImplementation(async (url) => (String(url).includes("/balances") ? new Response(JSON.stringify(balances), { status: 200 }) : new Response("{}", { status: 500 })));
    const res = await post({ wallet: me.address, issuedAtSec: at, signature: await me.sign(exposureMessage(me.address, at)) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { balances: { totalValueUsd: string } | null; pnl: unknown };
    expect(body.balances?.totalValueUsd).toBe("12.5");
    expect(body.pnl).toBeNull();
    const urls = fetchMock.mock.calls.map(([u]) => String(u)).sort();
    expect(urls).toEqual([
      `https://pro-api.coingecko.com/api/v3/onchain/wallets/${me.address}/balances?networks=solana&sort=value_usd_desc&per_page=10`,
      `https://pro-api.coingecko.com/api/v3/onchain/wallets/${me.address}/pnl?networks=solana&sort=total_buy_usd_desc&per_page=10`,
    ]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
