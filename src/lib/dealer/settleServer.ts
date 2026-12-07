// The dealer's live side of an atomic buy (D7): its delivery as instructions, the member's
// permission, signing a message the dealer composed, and a simulation before handing it over.
import "server-only";
import * as multisig from "@sqds/multisig";
import { PublicKey, type TransactionInstruction, type VersionedTransaction } from "@solana/web3.js";
import { address, signBytes } from "@solana/kit";
import { buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { instructionsOf } from "@/lib/squads/instructions";
import { syncDealer, type Dealer } from "./server";

/** The dealer's delivery to the vault as instructions, exactly as the SDK built them (T9b). Nothing is signed. */
export async function deliveryInstructions(dealer: Dealer, vault: string, mint: string, units: bigint): Promise<TransactionInstruction[]> {
  await syncDealer(dealer);
  const tx = await buildTransferTransaction({
    client: dealer.client,
    wallet: dealer.wallet,
    keys: dealer.keys,
    feePayer: dealer.address,
    recipient: address(vault),
    asset: address(mint),
    amount: units,
  });
  return instructionsOf(tx as Parameters<typeof instructionsOf>[0]);
}

/** Whether `member` is in the multisig with permission to execute. */
export async function memberCanExecute(dealer: Dealer, multisigAddr: string, member: string): Promise<boolean> {
  const ms = await multisig.accounts.Multisig.fromAccountAddress(dealer.connection, new PublicKey(multisigAddr));
  const entry = ms.members.find((m) => m.key.toBase58() === member);
  return entry !== undefined && multisig.types.Permissions.has(entry.permissions, multisig.types.Permission.Execute);
}

/** Adds the dealer's signature to a message the dealer composed. */
export async function signAsDealer(dealer: Dealer, tx: VersionedTransaction): Promise<void> {
  const sig = await signBytes(dealer.signer.keyPair.privateKey, tx.message.serialize());
  tx.addSignature(new PublicKey(dealer.address), sig);
}

export interface Simulated {
  readonly ok: boolean;
  readonly detail: string;
}

/** Simulates without signature checks (the member hasn't signed yet). Nothing is sent. */
export async function simulateUnsigned(dealer: Dealer, tx: VersionedTransaction): Promise<Simulated> {
  const { value } = await dealer.connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed" });
  if (value.err === null) return { ok: true, detail: `${value.unitsConsumed ?? "?"} compute units` };
  return { ok: false, detail: `${JSON.stringify(value.err)}; ${(value.logs ?? []).slice(-3).join(" | ")}` };
}
