import { describe, expect, it } from "vitest";
import { isSolanaAddress, parseMintInput } from "./mint";

const SPYX = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";

describe("pasting a token address", () => {
  it("accepts a bare Solana address, trimmed", () => {
    expect(parseMintInput(`  ${SPYX}\n`)).toEqual({ ok: true, mint: SPYX });
  });
  it("finds the address in a Solscan or CoinGecko link", () => {
    expect(parseMintInput(`https://solscan.io/token/${SPYX}`)).toEqual({ ok: true, mint: SPYX });
    expect(parseMintInput(`https://www.geckoterminal.com/solana/tokens/${SPYX}?x=1`)).toEqual({ ok: true, mint: SPYX });
  });
  it("refuses empty input, words, Ethereum addresses and links without exactly one address", () => {
    expect(parseMintInput("   ")).toEqual({ ok: false, reason: "empty" });
    expect(parseMintInput("nvidia")).toEqual({ ok: false, reason: "not_an_address" });
    expect(parseMintInput("0xdac17f958d2ee523a2206206994597c13d831ec7")).toEqual({ ok: false, reason: "not_an_address" });
    expect(parseMintInput("https://solscan.io/")).toEqual({ ok: false, reason: "not_an_address" });
    expect(parseMintInput(`https://x.io/${SPYX}/So11111111111111111111111111111111111111112`)).toEqual({ ok: false, reason: "not_an_address" });
  });
  it("refuses base58 text that isn't 32 bytes, and base58's excluded letters", () => {
    expect(isSolanaAddress("z".repeat(32))).toBe(false); // 32 characters, 24 bytes
    expect(isSolanaAddress(`${SPYX.slice(0, -1)}0`)).toBe(false);
    expect(isSolanaAddress(SPYX)).toBe(true);
  });
});
