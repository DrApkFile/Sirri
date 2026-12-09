import { describe, expect, it } from "vitest";
import { allowCgCall } from "@/lib/coingecko/allowlist";
import { checkExposureRequest, exposureMessage, type ExposureRequest } from "./request";

const ME = "Me111111111111111111111111111111111111111111";
const STRANGER = "Str4nger1111111111111111111111111111111111";
const NOW = 1_800_000_000;

// A fake verifier that accepts only ME's signature over the exact message it was given.
const verify = async (wallet: string, message: Uint8Array, signature: Uint8Array) =>
  wallet === ME && signature[0] === 1 && new TextDecoder().decode(message) === exposureMessage(ME, NOW);
const signed = (r: Partial<ExposureRequest> = {}): ExposureRequest => ({ wallet: ME, issuedAtSec: NOW, signature: new Uint8Array(64).fill(1), ...r });

describe("wallet exposure: only the wallet that signed", () => {
  it("accepts the connected wallet's own fresh signature and returns that wallet", async () => {
    expect(await checkExposureRequest(signed(), { nowSec: NOW + 30, verify })).toEqual({ ok: true, value: ME });
  });
  it("refuses another address with the same signature (no typed-in addresses)", async () => {
    expect(await checkExposureRequest(signed({ wallet: STRANGER }), { nowSec: NOW, verify })).toMatchObject({ ok: false, code: "EXPOSURE_UNSIGNED" });
  });
  it("refuses a bad signature and an old one", async () => {
    expect(await checkExposureRequest(signed({ signature: new Uint8Array(64) }), { nowSec: NOW, verify })).toMatchObject({ ok: false, code: "EXPOSURE_UNSIGNED" });
    expect(await checkExposureRequest(signed(), { nowSec: NOW + 601, verify })).toMatchObject({ ok: false, code: "EXPOSURE_STALE" });
  });
  it("A07: the browser's CoinGecko proxy refuses every wallet path", () => {
    for (const tail of ["balances", "pnl", "trades", "transfers"]) {
      expect(allowCgCall(["onchain", "wallets", STRANGER, tail], new URLSearchParams("networks=solana"))).toMatchObject({ ok: false, code: "CG_PATH_NOT_ALLOWED" });
    }
  });
  it("names the wallet and says nothing is kept, in the words the wallet shows", () => {
    expect(exposureMessage(ME, NOW)).toBe(`Sirri: show me what anyone can see about my wallet on Solana.\nCoinGecko reads its public history. Sirri keeps nothing.\nWallet: ${ME}\nAt: ${NOW}`);
  });
});
