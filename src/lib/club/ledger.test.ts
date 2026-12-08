import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "@/core/shares";
import { assertNoClubKey, toBase64Url } from "./invite";
import { ledgerId, openEntry, paymentChecks, sealEntry, type HistoryRow } from "./ledger";

const seed = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const other = Uint8Array.from({ length: 32 }, (_, i) => 200 - i);
const SIG = "5NPnuM9xBTpQB7BkboBAnG3nX7oXVjutbADdGTVmvWMes4iwNHAGvvRdypiSZSQ8uki76oakVdN2YYTkNs1kWJLP";
const entry: LedgerEntry = {
  seq: 0,
  member: "Gnck4QmYYz9gKG442MP5KbcdGniwmUKiS7dYKsC3g9BE",
  signature: SIG,
  payMint: "So11111111111111111111111111111111111111112",
  amountBase: 1_000_000_000n,
  decimals: 9,
  price: { usd: { mantissa: 15012n, exponent: 2 }, source: "coingecko:/simple/price", pricedAtSec: 1_700_000_000 },
  microUsd: 150_120_000n,
  navBeforeMicroUsd: 0n,
  unitsBefore: 0n,
  units: 150_120_000n,
  recordedAtSec: 1_700_000_030,
};

describe("shares ledger sealing (D8)", () => {
  it("round-trips an entry with the club key", async () => {
    const opened = await openEntry(seed, await sealEntry(seed, entry));
    expect(opened).toEqual({ kind: "entry", entry });
  });

  it("A10: the ledger id and the sealed entry don't contain the club key", async () => {
    const sealed = await sealEntry(seed, entry);
    const id = await ledgerId(seed);
    expect(() => assertNoClubKey(`/api/ledger/${id}`, seed)).not.toThrow();
    expect(() => assertNoClubKey(JSON.stringify(sealed), seed)).not.toThrow();
    expect(id).not.toContain(toBase64Url(seed));
  });

  it("A12: an entry sealed for another club doesn't open", async () => {
    const opened = await openEntry(other, await sealEntry(seed, entry));
    expect(opened.kind).toBe("unreadable");
  });

  it("A12: a ciphertext with one changed character doesn't open", async () => {
    const sealed = await sealEntry(seed, entry);
    const flipped = sealed.ct.slice(0, 10) + (sealed.ct[10] === "A" ? "B" : "A") + sealed.ct.slice(11);
    expect((await openEntry(seed, { ...sealed, ct: flipped })).kind).toBe("unreadable");
  });

  it("gives each club its own ledger id", async () => {
    expect(await ledgerId(seed)).not.toBe(await ledgerId(other));
  });
});

describe("payment checks from the vault's private history", () => {
  const row = (over: Partial<HistoryRow>): HistoryRow => ({ signature: SIG, direction: "inbound", kind: "privateTransfer", asset: entry.payMint, amount: 600n, slot: 1n, index: 0n, ...over });

  it("A12: confirms the inbound amount of a claimed payment", () => {
    const checks = paymentChecks([row({}), row({ amount: 400n })], [SIG]);
    expect(checks.get(SIG)).toEqual({ kind: "confirmed", payMint: entry.payMint, amountBase: 1_000n });
  });

  it("A12: doesn't confirm a signature the vault never received, or one that only went out", () => {
    expect(paymentChecks([], [SIG]).get(SIG)?.kind).toBe("unconfirmed");
    expect(paymentChecks([row({ direction: "outbound" })], [SIG]).get(SIG)?.kind).toBe("unconfirmed");
  });

  it("A12: doesn't confirm a payment that brought in two tokens", () => {
    expect(paymentChecks([row({}), row({ asset: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a" })], [SIG]).get(SIG)?.kind).toBe("unconfirmed");
  });
});
