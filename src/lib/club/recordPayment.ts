"use client";
// Turns a landed payment into the member's share (F19): reread the club at the payment's
// slot, then write the ledger entry at the club's value just before it.
import { refuse, type Result } from "@/core/errors";
import { valueMicroUsd } from "@/core/money";
import type { LedgerEntry } from "@/core/shares";
import { PAY_ASSET } from "@/lib/dealer/inventory";
import { recordShare } from "./ledgerClient";
import { loadSnapshot, SOL_KEY, type ClubSnapshot } from "./snapshot";
import type { StoredClub } from "./store";
import type { Unrecorded } from "./contribute";
import type { RecoveryMode } from "./recover";

export async function recordPayment(club: StoredClub, seed: Uint8Array, payment: Unrecorded, progress: (step: string) => void, slot?: bigint): Promise<Result<LedgerEntry>> {
  const snap = await loadSnapshot(club, seed, progress, slot);
  progress("Recording your share…");
  return recordWithSnapshot(snap, seed, payment, "after");
}

/**
 * The ledger entry for one payment, valued with this snapshot's SOL price. `after`: the club
 * before it is worth its value now minus the payment. `first` (recovery only, see recover.ts):
 * the vault's first payment into an empty ledger, so the club was worth nothing before it.
 */
export async function recordWithSnapshot(snap: ClubSnapshot, seed: Uint8Array, payment: Unrecorded, mode: RecoveryMode): Promise<Result<LedgerEntry>> {
  const price = snap.prices.get(SOL_KEY);
  if (price === undefined || price.kind === "unpriced") return refuse("PRICE_MISSING", price === undefined ? "no SOL price" : price.reason);
  const amountBase = BigInt(payment.lamports);
  const navAfter = mode === "first" ? { kind: "complete" as const, navMicroUsd: valueMicroUsd(amountBase, PAY_ASSET.decimals, price.usd), lines: [] } : snap.nav;
  return recordShare(
    seed,
    { member: payment.member, signature: payment.signature, payMint: snap.solMint, amountBase, decimals: PAY_ASSET.decimals },
    snap.history,
    snap.redemptions,
    navAfter,
    { usd: price.usd, source: price.source, pricedAtSec: price.pricedAtSec },
  );
}
