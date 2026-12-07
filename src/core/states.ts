// State machines for work that touches money. Transitions are a closed table;
// anything else is refused. `unknown` means "we sent something and can't tell if it
// landed": it has NO edge back to sending. Only an observation of the chain moves it.
import { accept, refuse, type Result } from "./errors";

export type TradeState =
  | "quoted"
  | "proposal_created"
  | "approved"
  | "delivered"
  | "paid"
  | "expired"
  | "refused"
  | "unknown"
  | "unpaid";

export type TradeEvent =
  | "proposal_created" // members put the payment proposal on chain
  | "threshold_reached" // enough approvals observed
  | "quote_expired"
  | "dealer_refused"
  | "dealer_delivered" // dealer's private delivery confirmed
  | "payment_executed" // proposal execution confirmed
  | "send_outcome_unknown" // a send timed out / ambiguous
  | "observed_paid" // chain check: execution found
  | "observed_not_paid" // chain check: blockhash expired, execution absent
  | "grace_elapsed"; // delivered but not paid after PAYMENT_GRACE_SEC

const TRADE: Readonly<Record<TradeState, Partial<Record<TradeEvent, TradeState>>>> = {
  quoted: { proposal_created: "proposal_created", quote_expired: "expired", send_outcome_unknown: "unknown" },
  proposal_created: { threshold_reached: "approved", quote_expired: "expired" },
  approved: { dealer_delivered: "delivered", dealer_refused: "refused", quote_expired: "expired", send_outcome_unknown: "unknown" },
  delivered: { payment_executed: "paid", send_outcome_unknown: "unknown", grace_elapsed: "unpaid" },
  unknown: { observed_paid: "paid", observed_not_paid: "unpaid" },
  paid: {},
  expired: {},
  refused: {},
  unpaid: { observed_paid: "paid" },
};

export function nextTrade(state: TradeState, event: TradeEvent): Result<TradeState> {
  const to = TRADE[state][event];
  if (to === undefined) return refuse("TRANSITION_NOT_ALLOWED", `trade: ${event} not allowed from ${state}`);
  return accept(to);
}

export function tradeEventsFrom(state: TradeState): readonly TradeEvent[] {
  return Object.keys(TRADE[state]) as TradeEvent[];
}

export type ContributionState = "building" | "sent" | "landed" | "failed" | "unknown";
export type ContributionEvent = "sent" | "confirmed" | "rejected" | "send_outcome_unknown" | "observed_landed" | "observed_absent";

const CONTRIBUTION: Readonly<Record<ContributionState, Partial<Record<ContributionEvent, ContributionState>>>> = {
  building: { sent: "sent", rejected: "failed" },
  sent: { confirmed: "landed", rejected: "failed", send_outcome_unknown: "unknown" },
  unknown: { observed_landed: "landed", observed_absent: "failed" },
  landed: {},
  failed: {},
};

export function nextContribution(state: ContributionState, event: ContributionEvent): Result<ContributionState> {
  const to = CONTRIBUTION[state][event];
  if (to === undefined) return refuse("TRANSITION_NOT_ALLOWED", `contribution: ${event} not allowed from ${state}`);
  return accept(to);
}

export type ClubSetupState = "none" | "multisig_created" | "vault_funded" | "vault_registered";
const SETUP_ORDER: readonly ClubSetupState[] = ["none", "multisig_created", "vault_funded", "vault_registered"];

export function nextSetup(state: ClubSetupState, to: ClubSetupState): Result<ClubSetupState> {
  if (SETUP_ORDER.indexOf(to) !== SETUP_ORDER.indexOf(state) + 1) {
    return refuse("TRANSITION_NOT_ALLOWED", `club setup: ${state} → ${to} skips or repeats a step`);
  }
  return accept(to);
}

// Atomic buys (D7). A `failed` settlement moved nothing on either side. `unknown` (sent, not
// seen by its blockhash's expiry) has no edge back to signing: only the chain moves it.
export type SettlementState = "quoted" | "bound" | "approved" | "signed" | "settled" | "failed" | "unknown" | "expired" | "refused";
export type SettlementEvent =
  | "quote_attached" // proposal created and the quote bound to it
  | "threshold_reached"
  | "dealer_signed" // the dealer returned its signed transaction
  | "landed"
  | "failed_on_chain"
  | "send_outcome_unknown"
  | "observed_landed"
  | "observed_absent" // blockhash expired and the signature was never seen
  | "quote_expired"
  | "dealer_refused";

const SETTLEMENT: Readonly<Record<SettlementState, Partial<Record<SettlementEvent, SettlementState>>>> = {
  quoted: { quote_attached: "bound", quote_expired: "expired" },
  bound: { threshold_reached: "approved", quote_expired: "expired" },
  approved: { dealer_signed: "signed", dealer_refused: "refused", quote_expired: "expired" },
  signed: { landed: "settled", failed_on_chain: "failed", send_outcome_unknown: "unknown" },
  unknown: { observed_landed: "settled", observed_absent: "failed" },
  failed: { dealer_signed: "signed" },
  settled: {},
  expired: {},
  refused: {},
};

export function nextSettlement(state: SettlementState, event: SettlementEvent): Result<SettlementState> {
  const to = SETTLEMENT[state][event];
  if (to === undefined) return refuse("TRANSITION_NOT_ALLOWED", `settlement: ${event} not allowed from ${state}`);
  return accept(to);
}

export function settlementEventsFrom(state: SettlementState): readonly SettlementEvent[] {
  return Object.keys(SETTLEMENT[state]) as SettlementEvent[];
}
