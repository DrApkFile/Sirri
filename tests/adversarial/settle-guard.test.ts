// D7: the dealer signs a settlement only for an approved proposal that pays it exactly, with
// a fresh quote attached to exactly that proposal, for a member who may execute.
import { describe, expect, it } from "vitest";
import { SETTLE_WINDOW_SEC, checkBinding, checkSettlement, type BindContext, type SettlementContext, type SignedQuote } from "@/lib/dealer/guard";

const NOW = 1_800_000_000;
const CLUB = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const DEALER = "H1GBciCKUpcA2qM92wHDaFLvtAqU2Fov3EuXNeCJqyLz";
const quote: SignedQuote = { id: "8d4b6f0e-6b8c-4d1f-9e7a-3f2b1c0d9e8f", club: CLUB, assetMint: "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a", assetUnits: 2857n, payMint: "SOL", payUnits: 13_400_000n, expiresAtSec: NOW + 60 };

const bind: BindContext = { quote, quoteSignatureValid: true, multisig: CLUB, transactionIndex: 4n, quoteAlreadyBound: false, proposalAlreadyBound: false, proposalStatus: "active", nowSec: NOW };

const settle: SettlementContext = {
  binding: { quoteId: quote.id, multisig: CLUB, transactionIndex: 4n, boundAtSec: NOW },
  quote,
  quoteSignatureValid: true,
  dealerAddress: DEALER,
  vaultRegistered: true,
  memberCanExecute: true,
  nowSec: NOW + 600,
  proposal: {
    multisig: CLUB,
    transactionIndex: 4n,
    status: "approved",
    onlyRingsInstructions: true,
    payment: { kind: "verified", payMint: "SOL", payUnits: 13_400_000n, recipient: DEALER, expiresAtSec: (1n << 64n) - 1n },
  },
};

describe("attaching a quote to a buy proposal", () => {
  it("attaches a fresh, signed quote to an open proposal of the same club", () => {
    expect(checkBinding(bind)).toEqual({ ok: true, value: { quoteId: quote.id, multisig: CLUB, transactionIndex: 4n, boundAtSec: NOW } });
  });
  it.each([
    ["an expired quote", { nowSec: NOW + 61 }, "QUOTE_EXPIRED"],
    ["a forged quote", { quoteSignatureValid: false }, "QUOTE_BAD_SIGNATURE"],
    ["another club's proposal", { multisig: DEALER }, "PROPOSAL_WRONG_SHAPE"],
    ["a quote already attached", { quoteAlreadyBound: true }, "QUOTE_USED"],
    ["a proposal that already has one", { proposalAlreadyBound: true }, "QUOTE_USED"],
    ["an executed proposal", { proposalStatus: "executed" }, "PROPOSAL_NOT_APPROVED"],
  ] as const)("refuses %s", (_name, over, code) => {
    expect(checkBinding({ ...bind, ...over })).toMatchObject({ ok: false, code });
  });
});

describe("A05 (settlement): the dealer signs only an exact, approved, attached buy", () => {
  it("signs when everything matches, long after the quote's own expiry but inside the window", () => {
    expect(checkSettlement(settle)).toMatchObject({ ok: true, value: { assetUnits: 2857n } });
  });
  const withPayment = (over: object): SettlementContext => ({ ...settle, proposal: { ...settle.proposal, payment: { ...(settle.proposal.payment as object), ...over } as SettlementContext["proposal"]["payment"] } });
  it.each([
    ["no attached quote", { ...settle, binding: undefined }, "QUOTE_NOT_ATTACHED"],
    ["a quote attached to another proposal", { ...settle, binding: { ...settle.binding!, transactionIndex: 5n } }, "PROPOSAL_WRONG_SHAPE"],
    ["the window passed", { ...settle, nowSec: NOW + SETTLE_WINDOW_SEC + 1 }, "BUY_WINDOW_PASSED"],
    ["a proposal still voting", { ...settle, proposal: { ...settle.proposal, status: "active" as const } }, "PROPOSAL_NOT_APPROVED"],
    ["a buy that already settled", { ...settle, proposal: { ...settle.proposal, status: "executed" as const } }, "QUOTE_USED"],
    ["a wallet that can't execute", { ...settle, memberCanExecute: false }, "MEMBER_NOT_ALLOWED"],
    ["extra instructions in the proposal", { ...settle, proposal: { ...settle.proposal, onlyRingsInstructions: false } }, "PROPOSAL_WRONG_SHAPE"],
    ["one lamport short", withPayment({ payUnits: 13_399_999n }), "PAYMENT_MISMATCH"],
    ["a payment to someone else", withPayment({ recipient: CLUB }), "PAYMENT_MISMATCH"],
    ["a payment proof about to expire", withPayment({ expiresAtSec: BigInt(NOW + 600 + 119) }), "PAYMENT_EXPIRING"],
    ["an unregistered vault", { ...settle, vaultRegistered: false }, "VAULT_NOT_REGISTERED"],
  ] as const)("A05: refuses %s", (_name, ctx, code) => {
    expect(checkSettlement(ctx)).toMatchObject({ ok: false, code });
  });
});
