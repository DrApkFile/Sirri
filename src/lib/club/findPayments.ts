"use client";
// "Find my payments": any member, in any browser, finds the club's private payments that came
// from their own Gloam account and records the ones the shares ledger is missing (after lost
// records, or a payment made in another browser). The wallet signs Gloam's account message once;
// that gives the member's Gloam account address, which signed each of their payments into the
// vault. Every entry goes through the same checks as "Record my share".
import { z } from "zod";
import { accept, refuse, type RefusalCode, type Result } from "@/core/errors";
import { apiFetch } from "./apiFetch";
import { readLedger } from "./ledgerClient";
import { contributions } from "@/core/shares";
import { recordWithSnapshot } from "./recordPayment";
import { inboundPayments, planRecovery, type InboundPayment } from "./recover";
import { loadSnapshot } from "./snapshot";
import type { StoredClub } from "./store";

export interface MessageSigner {
  readonly address: string;
  readonly signMessage: (message: Uint8Array) => Promise<Uint8Array>;
}

export interface FoundPayments {
  readonly recorded: readonly InboundPayment[];
  /** Entries already in the ledger for this wallet. */
  readonly alreadyRecorded: number;
  readonly blocked: readonly { readonly payment: InboundPayment; readonly reason: string }[];
  readonly failed: readonly { readonly payment: InboundPayment; readonly code: RefusalCode; readonly detail: string }[];
}

const TxReply = z.object({
  result: z.object({ transaction: z.object({ message: z.object({ header: z.object({ numRequiredSignatures: z.number() }), accountKeys: z.array(z.string()) }) }) }).nullable(),
});

/** The accounts that signed a transaction, read through Sirri's RPC proxy. */
async function signersOf(signature: string): Promise<readonly string[] | undefined> {
  const res = await apiFetch(
    "/api/solana/rpc",
    { method: "POST", json: { jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] } },
    [],
  );
  if (!res.ok) return undefined;
  const parsed = TxReply.safeParse(await res.json());
  if (!parsed.success || parsed.data.result === null) return undefined;
  const { header, accountKeys } = parsed.data.result.transaction.message;
  return accountKeys.slice(0, header.numRequiredSignatures);
}

/** The member's Gloam private account address (index 0, as Add money opens it): one message signature. */
export async function gloamAddressOf(wallet: MessageSigner): Promise<Result<string>> {
  const gloam = await import("@gloamtrade/sdk/solana");
  const message = gloam.solanaAccountMessage(0);
  const signature = await wallet.signMessage(message);
  if (!(await gloam.isPlainSolanaSignature(gloam.base58Decode(wallet.address), message, signature))) {
    return refuse("CONTRIBUTION_UNCONFIRMED", "this wallet signs messages in a way that can't open a Gloam account");
  }
  return accept(await gloam.solanaAccountAddress(signature, 0));
}

export async function findMyPayments(club: StoredClub, seed: Uint8Array, wallet: MessageSigner, progress: (step: string) => void): Promise<Result<FoundPayments>> {
  progress("Sign the message in your wallet to find your private account…");
  const gloam = await gloamAddressOf(wallet);
  if (!gloam.ok) return gloam;
  const snap = await loadSnapshot(club, seed, progress);
  progress("Checking the club's share records…");
  const ledger = await readLedger(seed, snap.history, snap.redemptions);
  if (!ledger.ok) return ledger;
  if (!ledger.value.checked.ok) return ledger.value.checked;
  const recorded = new Set(contributions(ledger.value.entries).map((e) => e.signature));

  progress("Looking for your payments in the club's private history…");
  const mine = new Set<string>();
  // Only payments the ledger doesn't have yet: each costs one read of a public transaction.
  const candidates = inboundPayments(snap.history, snap.solMint).filter((p) => !recorded.has(p.signature)).map((p) => p.signature);
  for (const sig of candidates) {
    const signers = await signersOf(sig);
    if (signers === undefined) return refuse("CONTRIBUTION_UNCONFIRMED", `couldn't read payment ${sig.slice(0, 8)}… on chain; try again`);
    if (signers.includes(gloam.value)) mine.add(sig);
  }

  const plan = planRecovery(snap.history, snap.solMint, recorded, mine, ledger.value.checked.value.totalUnits);
  const done: InboundPayment[] = [];
  const failed: { payment: InboundPayment; code: RefusalCode; detail: string }[] = [];
  for (const [i, { payment, mode }] of plan.record.entries()) {
    progress(`Recording your share for payment ${i + 1} of ${plan.record.length}…`);
    const r = await recordWithSnapshot(snap, seed, { multisig: club.multisig, member: wallet.address, signature: payment.signature, lamports: payment.amountBase.toString() }, mode);
    if (r.ok) done.push(payment);
    else if (r.code === "QUOTE_USED") continue; // recorded meanwhile (another tab): nothing to do
    else {
      failed.push({ payment, code: r.code, detail: r.detail });
      break; // later entries chain on this one's units
    }
  }
  const alreadyRecorded = ledger.value.entries.filter((e) => e.member === wallet.address).length;
  return accept({ recorded: done, alreadyRecorded, blocked: plan.blocked, failed });
}
