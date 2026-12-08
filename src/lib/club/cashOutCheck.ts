// The approver's check on a cash-out (PRD §3.4), pure. Before a member approves or pays out a
// cash-out vote, their browser decrypts the vote's private payment with the club key (on a copy
// of the vault's wallet) and this decides: the vault must lose exactly the recorded amount of
// the recorded token and nothing else, all of it to the recorded member's private account
// (its viewing key as registered with Rings on chain). Anything else is REDEMPTION_MISMATCH.
import { accept, refuse, type Result } from "@/core/errors";
import type { RedemptionEntry } from "@/core/shares";

export interface PaymentRow {
  readonly kind: string;
  readonly direction: string;
  readonly asset: string;
  readonly amount: bigint;
  /** Hex of the recipient's viewing key, as the row decrypts it; undefined if it doesn't say. */
  readonly toViewingKey: string | undefined;
}

export interface CashOutRead {
  /** Change in the vault's private balance per token if the vote ran (negative: leaves). */
  readonly deltas: ReadonlyMap<string, bigint>;
  /** The vault's rows for the vote's payment. */
  readonly rows: readonly PaymentRow[];
  /** Hex of the recipient's Rings-registered viewing key; undefined if not registered. */
  readonly recipientViewingKey: string | undefined;
  /** When the payment's proof stops being accepted (unix seconds). */
  readonly expiresAtSec: number;
}

export interface CashOutVerdict {
  readonly amountBase: bigint;
  readonly payMint: string;
  readonly expiresAtSec: number;
}

export function judgeCashOut(entry: RedemptionEntry, read: CashOutRead, nowSec: number): Result<CashOutVerdict> {
  const mismatch = (why: string) => refuse("REDEMPTION_MISMATCH", why);
  if (read.recipientViewingKey === undefined) return mismatch("the member's private account in the record isn't registered with Rings");
  for (const [mint, delta] of read.deltas) {
    if (mint === entry.payMint) continue;
    if (delta !== 0n) return mismatch(`the vote also moves ${delta} of ${mint}`);
  }
  const loses = -(read.deltas.get(entry.payMint) ?? 0n);
  if (loses !== entry.amountBase) return mismatch(`the vault would lose ${loses} of ${entry.payMint}; the record says ${entry.amountBase}`);
  const out = read.rows.filter((r) => r.direction === "outbound");
  if (out.length === 0) return mismatch("the club key reads no outbound payment in this vote");
  let paid = 0n;
  for (const r of out) {
    if (r.kind !== "privateTransfer") return mismatch(`the vote makes a ${r.kind}, not a private payment`);
    if (r.asset !== entry.payMint) return mismatch(`the vote pays in ${r.asset}, not ${entry.payMint}`);
    if (r.toViewingKey !== read.recipientViewingKey) return mismatch("the payment goes to someone other than the member's private account in the record");
    paid += r.amount;
  }
  if (paid !== entry.amountBase) return mismatch(`the payment is ${paid}; the record says ${entry.amountBase}`);
  if (read.expiresAtSec <= nowSec) return refuse("PAYMENT_EXPIRING", "this cash-out's payment proof has run out; cancel it and cash out again");
  return accept({ amountBase: entry.amountBase, payMint: entry.payMint, expiresAtSec: read.expiresAtSec });
}
