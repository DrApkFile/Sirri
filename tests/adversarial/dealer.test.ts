// A05, A06: the dealer delivers first, so every way to get an asset without paying must fail.
import { describe, expect, it } from "vitest";
import { MIN_PAYMENT_LIFETIME_SEC, checkDelivery, proposalKey, type DeliveryContext, type PaymentEvidence, type SignedQuote } from "@/lib/dealer/guard";
import { signQuote, verifyQuote } from "@/lib/dealer/quoteToken";

const NOW = 1_800_000_000;
const CLUB = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const DEALER = "Dea1erXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const SECRET = "ab".repeat(32);

const quote: SignedQuote = {
  id: "8d4b6f0e-6b8c-4d1f-9e7a-3f2b1c0d9e8f",
  club: CLUB,
  assetMint: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a",
  assetUnits: 2857n,
  payMint: "SOL",
  payUnits: 13_400_000n,
  expiresAtSec: NOW + 60,
};

const U64_MAX = (1n << 64n) - 1n;
const paid = (over: Partial<Extract<PaymentEvidence, { kind: "verified" }>> = {}): PaymentEvidence => ({
  kind: "verified",
  payMint: "SOL",
  payUnits: 13_400_000n,
  recipient: DEALER,
  expiresAtSec: BigInt(NOW + 900),
  ...over,
});

const good: DeliveryContext = {
  quote,
  quoteSignatureValid: true,
  usedQuoteIds: new Set(),
  filledProposals: new Set(),
  dealerAddress: DEALER,
  vaultRegistered: true,
  nowSec: NOW,
  proposal: {
    multisig: CLUB,
    transactionIndex: 3n,
    status: "approved",
    onlyRingsInstructions: true,
    payment: paid(),
  },
};

const withProposal = (p: Partial<DeliveryContext["proposal"]>): DeliveryContext => ({ ...good, proposal: { ...good.proposal, ...p } });

describe("A05 dealer refuses unless the proposal is approved and pays exactly the quote", () => {
  it("delivers when everything matches", () => {
    expect(checkDelivery(good)).toEqual({ ok: true, value: { quoteId: quote.id, club: CLUB, assetMint: quote.assetMint, assetUnits: 2857n } });
  });
  it.each(["draft", "active", "rejected", "executing", "executed", "cancelled", "missing"] as const)("A05: refuses a proposal that is %s", (status) => {
    expect(checkDelivery(withProposal({ status }))).toMatchObject({ ok: false, code: "PROPOSAL_NOT_APPROVED" });
  });
  it("A05: refuses one lamport short", () => {
    expect(checkDelivery(withProposal({ payment: paid({ payUnits: 13_399_999n }) }))).toMatchObject({ ok: false, code: "PAYMENT_MISMATCH" });
  });
  it("A05: refuses payment to someone else", () => {
    expect(checkDelivery(withProposal({ payment: paid({ recipient: CLUB }) }))).toMatchObject({ ok: false, code: "PAYMENT_MISMATCH" });
  });
  it("A05: refuses payment in a different token", () => {
    expect(checkDelivery(withProposal({ payment: paid({ payMint: "USDC" }) }))).toMatchObject({ ok: false, code: "PAYMENT_MISMATCH" });
  });
  it("A05: refuses when the payment can't be read (fails closed)", () => {
    expect(checkDelivery(withProposal({ payment: { kind: "unverifiable", reason: "T7" } }))).toMatchObject({ ok: false, code: "PAYMENT_UNVERIFIABLE" });
  });
  it("A05: refuses a proposal that runs anything besides the private transfer", () => {
    expect(checkDelivery(withProposal({ onlyRingsInstructions: false }))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses another club's proposal", () => {
    expect(checkDelivery(withProposal({ multisig: DEALER }))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
});

describe("A05 dealer refuses a payment that could expire before the club executes it", () => {
  it("A05: delivers when the payment proof never expires (u64 max, as T7's real proposal carried)", () => {
    expect(checkDelivery(withProposal({ payment: paid({ expiresAtSec: U64_MAX }) })).ok).toBe(true);
  });
  it("A05: delivers with exactly the minimum lifetime left", () => {
    expect(checkDelivery(withProposal({ payment: paid({ expiresAtSec: BigInt(NOW + MIN_PAYMENT_LIFETIME_SEC) }) })).ok).toBe(true);
  });
  it("A05: refuses one second under the minimum lifetime", () => {
    expect(checkDelivery(withProposal({ payment: paid({ expiresAtSec: BigInt(NOW + MIN_PAYMENT_LIFETIME_SEC - 1) }) }))).toMatchObject({ ok: false, code: "PAYMENT_EXPIRING" });
  });
  it("A05: refuses a payment proof that already expired", () => {
    expect(checkDelivery(withProposal({ payment: paid({ expiresAtSec: BigInt(NOW - 1) }) }))).toMatchObject({ ok: false, code: "PAYMENT_EXPIRING" });
  });
  it("A05: refuses a zero expiry rather than reading it as 'none'", () => {
    expect(checkDelivery(withProposal({ payment: paid({ expiresAtSec: 0n }) }))).toMatchObject({ ok: false, code: "PAYMENT_EXPIRING" });
  });
  it("A05: an exact, unexpired payment still can't buy a delivery to an unregistered vault", () => {
    expect(checkDelivery({ ...good, vaultRegistered: false })).toMatchObject({ ok: false, code: "VAULT_NOT_REGISTERED" });
  });
});

describe("A06 quote ids are single-use", () => {
  it("A06: refuses a quote already filled", () => {
    expect(checkDelivery({ ...good, usedQuoteIds: new Set([quote.id]) })).toMatchObject({ ok: false, code: "QUOTE_USED" });
  });
  it("A06: refuses a second quote against a proposal already delivered against", () => {
    expect(checkDelivery({ ...good, filledProposals: new Set([proposalKey(CLUB, 3n)]) })).toMatchObject({ ok: false, code: "QUOTE_USED" });
  });
  it("refuses an expired quote", () => {
    expect(checkDelivery({ ...good, nowSec: NOW + 61 })).toMatchObject({ ok: false, code: "QUOTE_EXPIRED" });
  });
  it("refuses an unknown quote", () => {
    expect(checkDelivery({ ...good, quote: undefined })).toMatchObject({ ok: false, code: "QUOTE_UNKNOWN" });
  });
});

describe("quote signatures", () => {
  it("verify only the exact terms that were signed", () => {
    const sig = signQuote(quote, SECRET);
    expect(verifyQuote(quote, sig, SECRET)).toBe(true);
    expect(verifyQuote({ ...quote, payUnits: quote.payUnits - 1n }, sig, SECRET)).toBe(false);
    expect(verifyQuote({ ...quote, assetUnits: quote.assetUnits + 1n }, sig, SECRET)).toBe(false);
    expect(verifyQuote(quote, sig, "cd".repeat(32))).toBe(false);
  });
  it("a forged signature is refused by the guard", () => {
    expect(checkDelivery({ ...good, quoteSignatureValid: false })).toMatchObject({ ok: false, code: "QUOTE_BAD_SIGNATURE" });
  });
});
