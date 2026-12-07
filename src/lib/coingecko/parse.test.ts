import { describe, expect, it } from "vitest";
import { mintKey, parsePriceReply } from "./parse";

const SPYX = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";

describe("CoinGecko price replies", () => {
  it("matches mints case-insensitively and keeps the source time", () => {
    const r = parsePriceReply({ [SPYX.toLowerCase()]: { usd: 710.24, last_updated_at: 1_800_000_000 } }, [SPYX], mintKey, "/simple/token_price/solana");
    expect(r.ok && r.value.get(SPYX)).toMatchObject({ kind: "priced", pricedAtSec: 1_800_000_000, usd: { mantissa: 71024n, exponent: 2 } });
  });
  it("a price without a timestamp is unpriced, not guessed", () => {
    const r = parsePriceReply({ solana: { usd: 150 } }, ["solana"], (k) => k, "/simple/price");
    expect(r.ok && r.value.get("solana")).toMatchObject({ kind: "unpriced" });
  });
  it("a token absent from the reply is unpriced", () => {
    const r = parsePriceReply({}, [SPYX], mintKey, "/simple/token_price/solana");
    expect(r.ok && r.value.get(SPYX)).toMatchObject({ kind: "unpriced" });
  });
  it("refuses a reply of the wrong shape", () => {
    expect(parsePriceReply({ solana: { usd: "150" } }, ["solana"], (k) => k, "/simple/price")).toMatchObject({ ok: false, code: "CG_SCHEMA" });
  });
});
