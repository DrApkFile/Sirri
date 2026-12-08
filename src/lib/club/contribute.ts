"use client";
// "Add money" (PRD §3.2): the member's Gloam private account pays the club vault privately,
// through Sirri's own Gloam-compatible relay (spike T4). The member's wallet only signs a
// message (to open the Gloam account) and, if the account is short, the public top-up.
import { z } from "zod";
import { VersionedTransaction } from "@solana/web3.js";
import type { SolanaMainWallet } from "@gloamtrade/sdk/solana";
import type { Network } from "@/lib/network";

export interface AdapterWallet {
  readonly address: string;
  readonly signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  readonly signTransaction: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
}

/** The wallet adapter as Gloam's main wallet. Gloam's add is v0, which web3.js round-trips byte for byte. */
export function gloamWallet(w: AdapterWallet): SolanaMainWallet {
  return {
    address: w.address,
    signMessage: (message) => w.signMessage(message),
    signTransaction: async (wire) => (await w.signTransaction(VersionedTransaction.deserialize(wire))).serialize(),
  };
}

export type PaidOutcome =
  | { readonly kind: "landed"; readonly signature: string; readonly slot: bigint | undefined }
  | { readonly kind: "unknown"; readonly signature: string } // may still land: check Solscan, never pay again blindly
  | { readonly kind: "failed"; readonly signature: string; readonly error: string };

export interface AddMoneyInput {
  readonly wallet: AdapterWallet;
  readonly network: Network;
  readonly origin: string;
  readonly vault: string;
  readonly lamports: bigint;
  readonly progress: (step: string) => void;
}

/** Opens the member's Gloam account, tops it up if short, and pays the vault privately. */
export async function addMoney(input: AddMoneyInput): Promise<PaidOutcome> {
  const gloam = await import("@gloamtrade/sdk/solana");
  const opts = { network: input.network, baseUrl: input.origin };
  input.progress("Opening your private account: sign the message in your wallet…");
  const account = await gloam.openSolanaAccount({ ...opts, wallet: gloamWallet(input.wallet) });
  try {
    if (!(await gloam.isSolanaAccountRegistered(account))) {
      input.progress("Setting up your private account (Sirri pays the network fee)…");
      await gloam.registerSolanaAccount(account);
    }
    input.progress("Reading your private balance…");
    const balances = await gloam.solanaBalances(account);
    const have = balances.sol ?? 0n;
    if (have < input.lamports) {
      input.progress("Moving SOL into your private account: approve in your wallet…");
      const added = await gloam.addToSolanaPrivate(account, { asset: "SOL", amount: input.lamports - have });
      if (added.state !== "landed") {
        const settled = await gloam.waitForSolanaTx({ signature: added.signature, blockhash: added.blockhash, signedTx: added.signedTx }, opts);
        if (settled.state !== "landed") return { kind: "failed", signature: added.signature, error: "the top-up into your private account didn't land, so nothing was paid to the club" };
      }
    }
    input.progress("Paying the club privately…");
    const paid = await gloam.paySolanaPrivately(account, { to: input.vault, asset: "SOL", amount: input.lamports });
    if (paid.state === "landed") return { kind: "landed", signature: paid.signature, slot: paid.slot };
    const settled = await gloam.waitForSolanaTx({ signature: paid.signature, blockhash: paid.blockhash, signedTx: paid.signedTx }, opts);
    if (settled.state === "landed") return { kind: "landed", signature: paid.signature, slot: settled.slot };
    if (settled.state === "pending") return { kind: "unknown", signature: paid.signature };
    return { kind: "failed", signature: paid.signature, error: settled.state === "failed" ? "the payment failed on Solana; nothing moved" : "the payment was never picked up; nothing moved" };
  } finally {
    gloam.closeSolanaAccount(account);
  }
}

/** Payments that landed but whose share isn't recorded yet (F19). Kept in this browser only. */
const PENDING_KEY = "sirri.unrecorded.v1";

const UnrecordedSchema = z.strictObject({
  multisig: z.string(),
  member: z.string(),
  signature: z.string(),
  lamports: z.string().regex(/^[1-9]\d*$/),
});
export type Unrecorded = z.infer<typeof UnrecordedSchema>;

function loadAll(): Unrecorded[] {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PENDING_KEY);
  } catch {
    return []; // storage blocked: nothing to offer; the payment itself is safe in the vault
  }
  if (raw === null) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return []; // corrupt list: treat as empty, the next save replaces it
  }
  const parsed = z.array(UnrecordedSchema).safeParse(json);
  return parsed.success ? parsed.data : [];
}

function saveAll(list: readonly Unrecorded[]): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    // storage blocked: the share can still be recorded now; it just can't be retried after a reload
  }
}

export function loadUnrecorded(multisig: string): Unrecorded[] {
  return loadAll().filter((u) => u.multisig === multisig);
}

export function rememberUnrecorded(u: Unrecorded): void {
  saveAll([...loadAll().filter((x) => x.signature !== u.signature), u]);
}

export function forgetUnrecorded(signature: string): void {
  saveAll(loadAll().filter((x) => x.signature !== signature));
}
