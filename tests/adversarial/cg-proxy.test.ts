// A07: the CoinGecko proxy only forwards listed calls, and never shows a key problem as data.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { allowCgCall } from "@/lib/coingecko/allowlist";

const SPYX = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const q = (s: string) => new URLSearchParams(s);

describe("A07 CoinGecko proxy refuses paths outside the allowlist", () => {
  it.each([
    [["coins", "list"], ""],
    [["key"], ""],
    [["..", "..", "etc", "passwd"], ""],
    [["simple", "price", "extra"], "ids=solana&vs_currencies=usd"],
    [["onchain", "networks", "solana", "tokens", "not-an-address", "info"], ""],
    [["coins", "solana", "market_chart"], "vs_currency=usd&days=9999"],
  ])("A07: refuses /%s?%s", (segments, search) => {
    expect(allowCgCall(segments, q(search))).toMatchObject({ ok: false, code: "CG_PATH_NOT_ALLOWED" });
  });

  it("A07: refuses unknown query keys (e.g. a smuggled api key)", () => {
    expect(allowCgCall(["simple", "price"], q("ids=solana&vs_currencies=usd&x_cg_pro_api_key=steal"))).toMatchObject({ ok: false, code: "CG_PATH_NOT_ALLOWED" });
  });
  it("A07: refuses repeated query keys", () => {
    expect(allowCgCall(["simple", "price"], q("ids=solana&ids=bitcoin&vs_currencies=usd"))).toMatchObject({ ok: false });
  });

  it("allows the calls Sirri makes", () => {
    expect(allowCgCall(["simple", "token_price", "solana"], q(`contract_addresses=${SPYX}&vs_currencies=usd&include_last_updated_at=true`)).ok).toBe(true);
    expect(allowCgCall(["onchain", "networks", "solana", "tokens", SPYX, "info"], q("")).ok).toBe(true);
    expect(allowCgCall(["coins", "solana", "market_chart"], q("vs_currency=usd&days=30")).ok).toBe(true);
    expect(allowCgCall(["onchain", "networks", "solana", "tokens", "multi", SPYX], q("include=top_pools")).ok).toBe(true);
    expect(allowCgCall(["onchain", "networks", "solana", "tokens", SPYX, "top_holders"], q("")).ok).toBe(true);
    expect(allowCgCall(["exchange_rates"], q("")).ok).toBe(true);
    expect(allowCgCall(["exchange_rates"], q("vs=ngn")).ok).toBe(false);
  });
});

describe("A07 proxy route", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const stubEnv = () => {
    vi.stubEnv("NEXT_PUBLIC_SOLANA_RINGS_NETWORK", "devnet");
    vi.stubEnv("COINGECKO_PLAN", "pro");
    vi.stubEnv("COINGECKO_API_KEY", "test-key-not-real");
    vi.stubEnv("DEALER_SPREAD_BPS", "50");
    vi.stubEnv("QUOTE_TTL_SEC", "60");
    vi.stubEnv("PRICE_MAX_AGE_SEC", "300");
  };
  // Loading the route (and Next's server code) once can take over 5 s on a cold run; pay it here,
  // under the same env, so the first test doesn't time out.
  beforeAll(async () => {
    stubEnv();
    await import("@/app/api/cg/[...path]/route");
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

  const call = async (path: string[], search = "") => {
    const { GET } = await import("@/app/api/cg/[...path]/route");
    return GET(new Request(`http://localhost/api/cg/${path.join("/")}${search}`), { params: Promise.resolve({ path }) });
  };

  it("A07: a refused path never reaches CoinGecko", async () => {
    const res = await call(["coins", "list"]);
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("A07: an upstream 401 becomes a 502, not data", async () => {
    fetchMock.mockResolvedValue(new Response('{"status":{"error_code":10002}}', { status: 401 }));
    const res = await call(["simple", "price"], "?ids=solana&vs_currencies=usd");
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "CG_UPSTREAM" });
  });

  it("adds the key server-side and passes allowed answers through", async () => {
    fetchMock.mockResolvedValue(new Response('{"solana":{"usd":150}}', { status: 200 }));
    const res = await call(["simple", "price"], "?ids=solana&vs_currencies=usd");
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://pro-api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
    expect(new Headers(init?.headers).get("x-cg-pro-api-key")).toBe("test-key-not-real");
  });
});
