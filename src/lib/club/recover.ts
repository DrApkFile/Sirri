// "Find my payments" (F19, after lost records): which of the club's private inbound payments
// a member may record now, and how each is valued. Pure: the browser side is findPayments.ts.
import type { HistoryRow } from "./ledger";

export interface InboundPayment {
  readonly signature: string;
  readonly slot: bigint;
  readonly index: bigint;
  readonly payMint: string;
  readonly amountBase: bigint;
}

const before = (a: { slot: bigint; index: bigint }, b: { slot: bigint; index: bigint }) => a.slot < b.slot || (a.slot === b.slot && a.index < b.index);

/**
 * Every private payment into the vault in `payMint`, one per signature (rows summed), oldest
 * first. A signature that brought in more than one token isn't a contribution and is left out.
 */
export function inboundPayments(history: readonly HistoryRow[], payMint: string): InboundPayment[] {
  const bySig = new Map<string, HistoryRow[]>();
  for (const r of history) {
    if (r.direction !== "inbound" || r.kind !== "privateTransfer") continue;
    bySig.set(r.signature, [...(bySig.get(r.signature) ?? []), r]);
  }
  const out: InboundPayment[] = [];
  for (const [signature, rows] of bySig) {
    if (new Set(rows.map((r) => r.asset)).size !== 1 || rows[0]?.asset !== payMint) continue;
    const first = rows.reduce((a, b) => (before(b, a) ? b : a));
    out.push({ signature, slot: first.slot, index: first.index, payMint, amountBase: rows.reduce((s, r) => s + r.amount, 0n) });
  }
  return out.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
}

/**
 * How a recovered payment is valued:
 * - `first`: the ledger is empty and this was the vault's very first private activity, so the
 *   club was worth nothing before it (the same as recording it at the time).
 * - `after`: the ledger has units; valued like a late "Record my share": the club's value now,
 *   minus this payment.
 */
export type RecoveryMode = "first" | "after";

export interface RecoveryPlan {
  readonly record: readonly { readonly payment: InboundPayment; readonly mode: RecoveryMode }[];
  readonly blocked: readonly { readonly payment: InboundPayment; readonly reason: string }[];
  readonly alreadyRecorded: number;
}

/**
 * Which of `mine` (payments this member's Gloam account signed) to record, in chain order.
 * With an empty ledger only the vault's first payment can start it: a later one would be
 * priced against money no unit owns yet, so it waits until that payment's member records it.
 */
export function planRecovery(history: readonly HistoryRow[], payMint: string, recorded: ReadonlySet<string>, mine: ReadonlySet<string>, unitsSoFar: bigint): RecoveryPlan {
  const payments = inboundPayments(history, payMint);
  const firstRow = history.reduce<HistoryRow | undefined>((a, b) => (a === undefined || before(b, a) ? b : a), undefined);
  const record: { payment: InboundPayment; mode: RecoveryMode }[] = [];
  const blocked: { payment: InboundPayment; reason: string }[] = [];
  let hasUnits = unitsSoFar > 0n;
  let alreadyRecorded = 0;
  for (const payment of payments) {
    if (!mine.has(payment.signature)) continue;
    if (recorded.has(payment.signature)) {
      alreadyRecorded += 1;
      continue;
    }
    if (hasUnits) {
      record.push({ payment, mode: "after" });
    } else if (firstRow !== undefined && firstRow.signature === payment.signature) {
      record.push({ payment, mode: "first" });
      hasUnits = true;
    } else {
      blocked.push({ payment, reason: "an earlier payment into the club isn't counted yet; the member who made it needs to use Find my payments first" });
    }
  }
  return { record, blocked, alreadyRecorded };
}
