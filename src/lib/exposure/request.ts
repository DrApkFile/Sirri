// "What strangers can see about your wallet": the request is a plain message signed by the
// connected wallet, so the server only ever looks up the wallet that asked. There is no field
// for any other address, and the CoinGecko proxy doesn't allow wallet paths (A07). Pure.
import { accept, refuse, type Result } from "@/core/errors";

export interface ExposureRequest {
  readonly wallet: string;
  readonly issuedAtSec: number;
  readonly signature: Uint8Array;
}

/** A signed request is good for 10 minutes either side of the server's clock. */
export const EXPOSURE_WINDOW_SEC = 600;

/** The exact text the wallet signs. Plain words, so the wallet shows what it agrees to. */
export function exposureMessage(wallet: string, issuedAtSec: number): string {
  return `Sirri: show me what anyone can see about my wallet on Solana.\nCoinGecko reads its public history. Sirri keeps nothing.\nWallet: ${wallet}\nAt: ${issuedAtSec}`;
}

export interface ExposureChecks {
  readonly nowSec: number;
  /** Ed25519 over the UTF-8 message, by `wallet`. */
  readonly verify: (wallet: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean>;
}

export async function checkExposureRequest(r: ExposureRequest, c: ExposureChecks): Promise<Result<string>> {
  if (Math.abs(c.nowSec - r.issuedAtSec) > EXPOSURE_WINDOW_SEC) return refuse("EXPOSURE_STALE", "the signed message is older than 10 minutes");
  const message = new TextEncoder().encode(exposureMessage(r.wallet, r.issuedAtSec));
  if (!(await c.verify(r.wallet, message, r.signature))) return refuse("EXPOSURE_UNSIGNED", "the signature is not this wallet's over this message");
  return accept(r.wallet);
}
