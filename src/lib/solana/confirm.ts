// Confirming a sent transaction over plain HTTP: poll getSignatureStatuses until it lands, fails,
// or its blockhash expires. Never a WebSocket: our RPC proxy has none (a subscription answers 405
// and web3.js's confirmTransaction then waits for the blockhash to expire). Used by the browser,
// the dealer and every script that sends.
import type { SignatureStatus } from "@solana/web3.js";

export type SendOutcome =
  | { readonly kind: "landed"; readonly signature: string }
  | { readonly kind: "failed"; readonly signature: string; readonly error: string }
  | { readonly kind: "unknown"; readonly signature: string }; // check the chain; never resend blindly

/** The two HTTP calls polling needs (a web3.js Connection has both). */
export interface StatusReader {
  getSignatureStatuses(signatures: string[], config?: { searchTransactionHistory: boolean }): Promise<{ value: (SignatureStatus | null)[] }>;
  getBlockHeight(commitment: "confirmed"): Promise<number>;
}

export interface PollOptions {
  readonly intervalMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function read(status: SignatureStatus | null | undefined, signature: string): SendOutcome | undefined {
  if (status === null || status === undefined) return undefined;
  if (status.err !== null) return { kind: "failed", signature, error: JSON.stringify(status.err) };
  if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") return { kind: "landed", signature };
  return undefined; // processed only: keep polling
}

/**
 * Polls until the signature is confirmed (landed), failed, or the chain is past `lastValidBlockHeight`.
 * At expiry it asks once more with the full history, so a transaction that landed in the last
 * block is never reported as unknown; `unknown` then means it is not on chain.
 */
export async function pollSignature(rpc: StatusReader, signature: string, lastValidBlockHeight: number, opts: PollOptions = {}): Promise<SendOutcome> {
  const sleep = opts.sleep ?? wait;
  const interval = opts.intervalMs ?? 1_500;
  for (;;) {
    const now = read((await rpc.getSignatureStatuses([signature])).value[0], signature);
    if (now !== undefined) return now;
    if ((await rpc.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      const last = read((await rpc.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0], signature);
      return last ?? { kind: "unknown", signature };
    }
    await sleep(interval);
  }
}

