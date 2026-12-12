// Automatic sync to Neon (task 24, D21; replaces the manual backup of D18): the sealed blob's
// shape, the text a wallet signs to open a sync session, and the limits. Server-safe, no secrets.
import { z } from "zod";

/** At most this many characters of ciphertext (gzip before sealing keeps real data far below it). */
export const SYNC_CT_MAX = 400_000;
/** How fresh the signed "open sync" request must be. */
export const SYNC_WINDOW_SEC = 600;
/** A sync session lasts 30 days, so a browser syncs without asking the wallet again. */
export const SYNC_SESSION_SEC = 30 * 86_400;

const IV = z.string().regex(/^[A-Za-z0-9_-]{16}$/);

/** v1: a D18 backup (clubs only, not compressed). v2: every synced value, gzipped, then sealed. */
export const SealedVault = z.discriminatedUnion("v", [
  z.strictObject({ v: z.literal(1), iv: IV, ct: z.string().regex(/^[A-Za-z0-9_-]+$/).max(64_000) }),
  z.strictObject({ v: z.literal(2), iv: IV, ct: z.string().regex(/^[A-Za-z0-9_-]+$/).max(SYNC_CT_MAX) }),
]);
export type SealedVault = z.infer<typeof SealedVault>;

/** The timestamped text a wallet signs to open a 30-day sync session (sent to the server). */
export function syncOpenMessage(wallet: string, issuedAtSec: number): string {
  return `Sirri: sync my sealed data on this device.\nWallet: ${wallet}\nAt: ${issuedAtSec}`;
}
