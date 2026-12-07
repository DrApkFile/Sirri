"use client";
// Turns a landed payment into the member's share (F19): reread the club at the payment's
// slot, then write the ledger entry at the club's value just before it.
import { refuse, type Result } from "@/core/errors";
import type { LedgerEntry } from "@/core/shares";
import { PAY_ASSET } from "@/lib/dealer/inventory";
import { recordShare } from "./ledgerClient";
import { loadSnapshot, SOL_KEY } from "./snapshot";
import type { StoredClub } from "./store";
import type { Unrecorded } from "./contribute";

export async function recordPayment(club: StoredClub, seed: Uint8Array, payment: Unrecorded, progress: (step: string) => void, slot?: bigint): Promise<Result<LedgerEntry>> {
  const snap = await loadSnapshot(club, seed, progress, slot);
  const price = snap.prices.get(SOL_KEY);
  if (price === undefined || price.kind === "unpriced") return refuse("PRICE_MISSING", price === undefined ? "no SOL price" : price.reason);
  progress("Recording your share…");
  return recordShare(
    seed,
    { member: payment.member, signature: payment.signature, payMint: snap.solMint, amountBase: BigInt(payment.lamports), decimals: PAY_ASSET.decimals },
    snap.history,
    snap.nav,
    { usd: price.usd, source: price.source, pricedAtSec: price.pricedAtSec },
  );
}
