import { describe, expect, it } from "vitest";
import { coingeckoKnows } from "./lookup";

const MINT = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("checking CoinGecko knows a pasted token", () => {
  it("knows it when its token info names the same address", async () => {
    expect(await coingeckoKnows(MINT, reply(200, { data: { attributes: { address: MINT, name: "SP500 xStock", symbol: "SPYx" } } }))).toEqual({ kind: "known", name: "SP500 xStock", symbol: "SPYx" });
  });
  it("doesn't know it on 404 or a reply for another address", async () => {
    expect(await coingeckoKnows(MINT, reply(404, { status: { error_code: 404 } }))).toEqual({ kind: "unknown" });
    expect(await coingeckoKnows(MINT, reply(200, { data: { attributes: { address: "other" } } }))).toEqual({ kind: "unknown" });
  });
  it("says it couldn't check on any other status or a network error", async () => {
    expect(await coingeckoKnows(MINT, reply(502, {}))).toEqual({ kind: "unreachable" });
    expect(await coingeckoKnows(MINT, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toEqual({ kind: "unreachable" });
  });
});
