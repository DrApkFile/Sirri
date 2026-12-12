// What the browser and the server agree on for the club-key backup (D18): the sealed blob's
// shape and the timestamped request text a wallet signs. No keys and nothing secret here.
import { z } from "zod";

const enc = new TextEncoder();
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;

/** At most this many characters of ciphertext: room for about 100 clubs. */
export const BACKUP_CT_MAX = 64_000;
export const BACKUP_WINDOW_SEC = 600;

export const SealedBackup = z.strictObject({
  v: z.literal(1),
  iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  ct: z.string().regex(/^[A-Za-z0-9_-]+$/).max(BACKUP_CT_MAX),
});
export type SealedBackup = z.infer<typeof SealedBackup>;

export type BackupAction = "put" | "get" | "delete";

/** The timestamped text that proves a backup request is this wallet's (sent to the server). */
export function requestMessage(r: { action: BackupAction; wallet: string; issuedAtSec: number; blobHash?: string }): string {
  const what = r.action === "put" ? `save my sealed club-key backup.\nBackup: ${r.blobHash ?? ""}` : r.action === "get" ? "read my sealed club-key backup." : "delete my sealed club-key backup.";
  return `Sirri: ${what}\nWallet: ${r.wallet}\nAt: ${r.issuedAtSec}`;
}

/** SHA-256 of the sealed blob's canonical text, hex: what a "put" signature covers. */
export async function blobHash(b: SealedBackup): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf(enc.encode(`${b.v}.${b.iv}.${b.ct}`))));
  return [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
}

