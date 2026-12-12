// Closed set of refusal codes. Every refusal in the app is one of these; the UI maps
// each to plain language in `src/components/refusalText.ts`.
export const REFUSAL_CODES = [
  "NAV_INCOMPLETE",
  "NAV_ZERO",
  "NAV_WITHOUT_UNITS",
  "AMOUNT_NOT_POSITIVE",
  "AMOUNT_TOO_SMALL",
  "UNITS_EXCEED_HOLDING",
  "PRICE_MISSING",
  "PRICE_STALE",
  "PRICE_MALFORMED",
  "PRICE_NOT_COINGECKO",
  "QUOTE_EXPIRED",
  "QUOTE_USED",
  "QUOTE_UNKNOWN",
  "QUOTE_BAD_SIGNATURE",
  "PROPOSAL_NOT_APPROVED",
  "PROPOSAL_WRONG_SHAPE",
  "PAYMENT_MISMATCH",
  "PAYMENT_UNVERIFIABLE",
  "PAYMENT_EXPIRING",
  "VAULT_NOT_REGISTERED",
  "DEALER_UNAVAILABLE",
  "TRANSITION_NOT_ALLOWED",
  "CG_PATH_NOT_ALLOWED",
  "CG_UPSTREAM",
  "QUOTE_TOO_LARGE",
  "LIQUIDITY_UNKNOWN",
  "CG_SCHEMA",
  "INVITE_MALFORMED",
  "CLUB_KEY_LEAK",
  "MEMBER_NOT_ALLOWED",
  "QUOTE_NOT_ATTACHED",
  "BUY_WINDOW_PASSED",
  "SETTLEMENT_PENDING",
  "SETTLEMENT_WOULD_FAIL",
  "SETTLEMENT_TX_MISMATCH",
  "SETTLEMENT_TX_CHANGED",
  "LEDGER_BROKEN",
  "LEDGER_CONFLICT",
  "STORE_UNAVAILABLE",
  "CONTRIBUTION_UNCONFIRMED",
  "NOT_BUILT",
  "CONFIG_MISSING",
  "LISTING_INVALID",
  "LISTING_STALE",
  "LISTING_UNSIGNED",
  "LISTING_UNREADABLE",
  "LISTING_NOT_MEMBER",
  "CHAT_INVALID",
  "CHAT_SESSION_INVALID",
  "CHAT_SESSION_EXPIRED",
  "CHAT_NOT_MEMBER",
  "CHAT_MEMBERS_UNREADABLE",
  "REDEMPTION_OPEN",
  "REDEMPTION_UNCONFIRMED",
  "REDEMPTION_NEEDS_CASH",
  "REDEMPTION_NOT_RECORDED",
  "REDEMPTION_MISMATCH",
  "REDEMPTION_NO_ACCOUNT",
  "REDEMPTION_NOT_PROPOSED",
  "EXPOSURE_INVALID",
  "EXPOSURE_STALE",
  "EXPOSURE_UNSIGNED",
  "MIRROR_BAR_FAILED",
  "MIRROR_RATE_LIMITED",
  "MIRROR_BUSY",
  "MIRROR_DEALER_LOW",
  "MIRROR_MAINNET_ONLY",
  "MIRROR_NOT_MADE",
  "BACKUP_INVALID",
  "BACKUP_STALE",
  "BACKUP_UNSIGNED",
  "BACKUP_NOT_FOUND",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

export interface Refusal {
  readonly ok: false;
  readonly code: RefusalCode;
  readonly detail: string;
}

export interface Accepted<T> {
  readonly ok: true;
  readonly value: T;
}

export type Result<T> = Accepted<T> | Refusal;

export function accept<T>(value: T): Accepted<T> {
  return { ok: true, value };
}

export function refuse(code: RefusalCode, detail: string): Refusal {
  return { ok: false, code, detail };
}
