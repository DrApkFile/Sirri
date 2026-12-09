"use client";
// Browser-side Solana plumbing. All RPC goes through Sirri's own /api/solana/rpc
// (vendored Gloam proxy), so no API key ever reaches the page.
import { Connection, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { accept, refuse, type Result } from "@/core/errors";
import { pollSignature, type SendOutcome } from "./confirm";

export type { SendOutcome } from "./confirm";

export function browserConnection(origin: string): Connection {
  return new Connection(`${origin}/api/solana/rpc`, { commitment: "confirmed" });
}

export type SignTx = (tx: VersionedTransaction) => Promise<VersionedTransaction>;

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
  return pollSignature(connection, signature, lastValidBlockHeight);
}

/**
 * The wallet signs a transaction someone else already signed (D7: the dealer signs first).
 * Refuses a wallet that hands back a different message (A10, W1): the dealer's signature
 * would no longer verify, and we never send what the member didn't check.
 */
export async function signPresigned(tx: VersionedTransaction, signTransaction: SignTx): Promise<Result<VersionedTransaction>> {
  const sent = tx.message.serialize();
  const signed = await signTransaction(VersionedTransaction.deserialize(tx.serialize()));
  const back = signed.message.serialize();
  if (back.length !== sent.length || back.some((b, i) => b !== sent[i])) {
    return refuse("SETTLEMENT_TX_CHANGED", "the wallet returned a different message than it was given");
  }
  const kept = tx.signatures.every((sig, i) => sig.every((b) => b === 0) || sig.every((b, j) => b === signed.signatures[i]?.[j]));
  if (!kept) return refuse("SETTLEMENT_TX_CHANGED", "the wallet dropped or replaced the dealer's signature");
  return accept(signed);
}

/** Sends a fully signed transaction once and polls until landed, failed, or its blockhash expires (then `unknown`: never resend blindly). */
export async function sendSigned(connection: Connection, signed: VersionedTransaction, lastValidBlockHeight: number): Promise<SendOutcome> {
  const signature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  return pollSignature(connection, signature, lastValidBlockHeight);
}
