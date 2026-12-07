// The dealer's delivery guard (A05, A06). Pure: callers gather the facts, this decides.
// The dealer delivers first, so this is the only thing standing between it and a free
// asset. Every check fails closed.
import { accept, refuse, type Result } from "@/core/errors";
import type { ProposalStatus } from "@/lib/squads/instructions";

/**
 * The club's payment proof must outlive delivery plus the members' execute. Below this
 * the dealer would deliver against a payment that can no longer land.
 */
export const MIN_PAYMENT_LIFETIME_SEC = 120;

export interface SignedQuote {
  readonly id: string;
  readonly club: string; // multisig address
  readonly assetMint: string;
  readonly assetUnits: bigint;
  readonly payMint: string;
  readonly payUnits: bigint;
  readonly expiresAtSec: number;
}

/**
 * What the dealer could establish about the payment inside the proposal (spike T7):
 * the amount its own keys decrypt from the unexecuted transfer, and when that
 * transfer's proof expires (u64 seconds; u64 max means no expiry).
 */
export type PaymentEvidence =
  | { readonly kind: "verified"; readonly payMint: string; readonly payUnits: bigint; readonly recipient: string; readonly expiresAtSec: bigint }
  | { readonly kind: "unverifiable"; readonly reason: string };

export interface ProposalFacts {
  readonly multisig: string;
  readonly transactionIndex: bigint;
  readonly status: ProposalStatus;
  readonly onlyRingsInstructions: boolean; // inner message: compute budget + one Rings pool instruction only
  readonly payment: PaymentEvidence;
}

export interface DeliveryContext {
  readonly quote: SignedQuote | undefined;
  readonly quoteSignatureValid: boolean;
  readonly usedQuoteIds: ReadonlySet<string>;
  readonly filledProposals: ReadonlySet<string>; // proposalKey(...) of proposals already delivered against
  readonly dealerAddress: string;
  readonly vaultRegistered: boolean; // the club vault has a Rings registry record, so it can be paid privately
  readonly proposal: ProposalFacts;
  readonly nowSec: number;
}

export interface DeliveryOrder {
  readonly quoteId: string;
  readonly club: string;
  readonly assetMint: string;
  readonly assetUnits: bigint;
}

/** A Squads vault transaction stores no memo on chain, so a quote binds to (club, index) and both are single-use. */
export function proposalKey(multisig: string, transactionIndex: bigint): string {
  return `${multisig}:${transactionIndex.toString()}`;
}

function checkPayment(ctx: Pick<DeliveryContext, "proposal" | "dealerAddress" | "nowSec">, quote: SignedQuote): Result<true> {
  const pay = ctx.proposal.payment;
  if (pay.kind === "unverifiable") return refuse("PAYMENT_UNVERIFIABLE", pay.reason);
  if (pay.recipient !== ctx.dealerAddress) return refuse("PAYMENT_MISMATCH", "payment does not go to the dealer");
  if (pay.payMint !== quote.payMint) return refuse("PAYMENT_MISMATCH", "payment is in a different token than quoted");
  if (pay.payUnits !== quote.payUnits) return refuse("PAYMENT_MISMATCH", `payment is ${pay.payUnits}, quote says ${quote.payUnits}`);
  const secondsLeft = pay.expiresAtSec - BigInt(ctx.nowSec);
  if (secondsLeft < BigInt(MIN_PAYMENT_LIFETIME_SEC)) {
    return refuse("PAYMENT_EXPIRING", `payment proof has ${secondsLeft}s left; at least ${MIN_PAYMENT_LIFETIME_SEC}s needed`);
  }
  return accept(true);
}

export function checkDelivery(ctx: DeliveryContext): Result<DeliveryOrder> {
  const { quote, proposal } = ctx;
  if (quote === undefined) return refuse("QUOTE_UNKNOWN", "no such quote");
  if (!ctx.quoteSignatureValid) return refuse("QUOTE_BAD_SIGNATURE", "quote was not signed by this dealer");
  if (ctx.usedQuoteIds.has(quote.id)) return refuse("QUOTE_USED", "this quote has already been filled");
  if (ctx.nowSec > quote.expiresAtSec) return refuse("QUOTE_EXPIRED", "quote expired; ask for a new one");
  if (proposal.multisig !== quote.club) return refuse("PROPOSAL_WRONG_SHAPE", "proposal belongs to a different club");
  if (proposal.status !== "approved") return refuse("PROPOSAL_NOT_APPROVED", `proposal is ${proposal.status}, not approved`);
  if (ctx.filledProposals.has(proposalKey(proposal.multisig, proposal.transactionIndex))) {
    return refuse("QUOTE_USED", "this proposal has already been delivered against");
  }
  if (!proposal.onlyRingsInstructions) return refuse("PROPOSAL_WRONG_SHAPE", "proposal runs instructions other than one private transfer");
  const paid = checkPayment(ctx, quote);
  if (!paid.ok) return paid;
  if (!ctx.vaultRegistered) return refuse("VAULT_NOT_REGISTERED", "the club vault has no private address registered, so it can't receive privately");
  return accept({ quoteId: quote.id, club: quote.club, assetMint: quote.assetMint, assetUnits: quote.assetUnits });
}

// ---- Atomic settlement (D7) ----
// The quote is attached ("bound") to the club's proposal right after it is created, while the
// quote is fresh. From then the price holds for SETTLE_WINDOW_SEC while members approve.

/** How long a bound price holds while members approve: the dealer's price risk. */
export const SETTLE_WINDOW_SEC = 30 * 60;

export interface Binding {
  readonly quoteId: string;
  readonly multisig: string;
  readonly transactionIndex: bigint;
  readonly boundAtSec: number;
}

export interface BindContext {
  readonly quote: SignedQuote | undefined;
  readonly quoteSignatureValid: boolean;
  readonly multisig: string;
  readonly transactionIndex: bigint;
  readonly quoteAlreadyBound: boolean;
  readonly proposalAlreadyBound: boolean;
  readonly proposalStatus: ProposalStatus;
  readonly nowSec: number;
}

export function checkBinding(ctx: BindContext): Result<Binding> {
  const { quote } = ctx;
  if (quote === undefined) return refuse("QUOTE_UNKNOWN", "no such quote");
  if (!ctx.quoteSignatureValid) return refuse("QUOTE_BAD_SIGNATURE", "quote was not signed by this dealer");
  if (ctx.nowSec > quote.expiresAtSec) return refuse("QUOTE_EXPIRED", "quote expired before it was attached; ask for a new one");
  if (ctx.multisig !== quote.club) return refuse("PROPOSAL_WRONG_SHAPE", "proposal belongs to a different club than the quote");
  if (ctx.quoteAlreadyBound) return refuse("QUOTE_USED", "this quote is already attached to a buy");
  if (ctx.proposalAlreadyBound) return refuse("QUOTE_USED", "this proposal already has a quote");
  if (ctx.proposalStatus !== "active" && ctx.proposalStatus !== "approved") {
    return refuse("PROPOSAL_NOT_APPROVED", `proposal is ${ctx.proposalStatus}; attach a quote to a proposal that is open for votes`);
  }
  return accept({ quoteId: quote.id, multisig: ctx.multisig, transactionIndex: ctx.transactionIndex, boundAtSec: ctx.nowSec });
}

export interface SettlementContext {
  readonly binding: Binding | undefined;
  readonly quote: SignedQuote | undefined;
  readonly quoteSignatureValid: boolean;
  readonly dealerAddress: string;
  readonly vaultRegistered: boolean;
  readonly memberCanExecute: boolean; // the member is in the multisig with execute permission
  readonly proposal: ProposalFacts;
  readonly nowSec: number;
}

export function checkSettlement(ctx: SettlementContext): Result<DeliveryOrder> {
  const { binding, quote, proposal } = ctx;
  if (binding === undefined) return refuse("QUOTE_NOT_ATTACHED", "no quote is attached to this proposal");
  if (quote === undefined || quote.id !== binding.quoteId) return refuse("QUOTE_UNKNOWN", "the attached quote is unknown to this dealer");
  if (!ctx.quoteSignatureValid) return refuse("QUOTE_BAD_SIGNATURE", "quote was not signed by this dealer");
  if (binding.multisig !== proposal.multisig || binding.transactionIndex !== proposal.transactionIndex || quote.club !== proposal.multisig) {
    return refuse("PROPOSAL_WRONG_SHAPE", "the quote is attached to a different proposal");
  }
  if (ctx.nowSec > binding.boundAtSec + SETTLE_WINDOW_SEC) return refuse("BUY_WINDOW_PASSED", `approved more than ${SETTLE_WINDOW_SEC / 60} minutes after the price was attached`);
  if (proposal.status === "executed") return refuse("QUOTE_USED", "this buy has already settled");
  if (proposal.status !== "approved") return refuse("PROPOSAL_NOT_APPROVED", `proposal is ${proposal.status}, not approved`);
  if (!ctx.memberCanExecute) return refuse("MEMBER_NOT_ALLOWED", "this wallet isn't a club member who can execute");
  if (!proposal.onlyRingsInstructions) return refuse("PROPOSAL_WRONG_SHAPE", "proposal runs instructions other than one private transfer");
  const paid = checkPayment({ proposal, dealerAddress: ctx.dealerAddress, nowSec: ctx.nowSec }, quote);
  if (!paid.ok) return paid;
  if (!ctx.vaultRegistered) return refuse("VAULT_NOT_REGISTERED", "the club vault has no private address registered, so it can't receive privately");
  return accept({ quoteId: quote.id, club: quote.club, assetMint: quote.assetMint, assetUnits: quote.assetUnits });
}
