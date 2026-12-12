// Who may save, read or delete a sealed club-key backup (D18): only the wallet itself, by a fresh
// signature over the request text; a "put" signature covers the exact blob. Pure.
import { accept, refuse, type Result } from "@/core/errors";
import { BACKUP_WINDOW_SEC, blobHash, requestMessage, type BackupAction, type SealedBackup } from "@/lib/club/backupWire";

export interface BackupRequest {
  readonly action: BackupAction;
  readonly wallet: string;
  readonly issuedAtSec: number;
  readonly signature: Uint8Array;
  readonly backup?: SealedBackup;
}

export async function checkBackupRequest(
  r: BackupRequest,
  c: { nowSec: number; verify: (wallet: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean> },
): Promise<Result<BackupRequest>> {
  if ((r.action === "put") !== (r.backup !== undefined)) return refuse("BACKUP_INVALID", "a backup goes with put, and only with put");
  if (Math.abs(c.nowSec - r.issuedAtSec) > BACKUP_WINDOW_SEC) return refuse("BACKUP_STALE", "the signed request is older than 10 minutes");
  const hash = r.backup === undefined ? undefined : await blobHash(r.backup);
  const text = requestMessage({ action: r.action, wallet: r.wallet, issuedAtSec: r.issuedAtSec, ...(hash === undefined ? {} : { blobHash: hash }) });
  if (!(await c.verify(r.wallet, new TextEncoder().encode(text), r.signature))) return refuse("BACKUP_UNSIGNED", "the signature is not this wallet's over this request");
  return accept(r);
}
