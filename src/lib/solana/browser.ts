"use client";
// Browser-side Solana plumbing. All RPC goes through Sirri's own /api/solana/rpc
// (vendored Gloam proxy), so no API key ever reaches the page.
import { Connection, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";

export function browserConnection(origin: string): Connection {
  return new Connection(`${origin}/api/solana/rpc`, { commitment: "confirmed" });
}

export type SignTx = (tx: VersionedTransaction) => Promise<VersionedTransaction>;

export type SendOutcome =
  | { readonly kind: "landed"; readonly signature: string }
  | { readonly kind: "failed"; readonly signature: string; readonly error: string }
  | { readonly kind: "unknown"; readonly signature: string }; // check Solscan; never resend blindly

/** Sign with the wallet (plus any extra local signers), send, and poll until landed or the blockhash expires. */
export async function signAndSend(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
  signTransaction: SignTx,
  extraSign: (tx: VersionedTransaction) => void = () => {},
): Promise<SendOutcome> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message();
  const unsigned = new VersionedTransaction(message);
  extraSign(unsigned);
  const signed = await signTransaction(unsigned);
  const signature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status !== null && status !== undefined) {
      if (status.err !== null) return { kind: "failed", signature, error: JSON.stringify(status.err) };
      if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") return { kind: "landed", signature };
    }
    const height = await connection.getBlockHeight("confirmed");
    if (height > lastValidBlockHeight) return { kind: "unknown", signature };
    await new Promise((r) => setTimeout(r, 1_500));
  }
}
