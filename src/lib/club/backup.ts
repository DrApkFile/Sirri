// Club-key backup (task 24 step 3, D18): this browser's clubs (their keys included) sealed with a
// key only the member's wallet can recreate, then stored on Sirri's server as ciphertext.
//
// The sealing key is HKDF-SHA256 over the wallet's signature of a fixed message. Ed25519
// signatures are deterministic (RFC 8032), so the same wallet signing the same text gives the same
// key on any device. That signature never leaves the browser: the server gets only the sealed
// blob, and a separate, timestamped signature proves the request is the wallet's own.
import { z } from "zod";
import { StoredClubSchema, type StoredClub } from "./store";
import { BACKUP_CT_MAX, type SealedBackup } from "./backupWire";

export { blobHash, requestMessage, SealedBackup, type BackupAction } from "./backupWire";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;

export function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64u(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/**
 * The fixed text the wallet signs to make the sealing key. No time in it, so it gives the same
 * key every time. Its words say it is for the backup only; Sirri never asks for it anywhere else.
 */
export function unlockMessage(wallet: string): string {
  return `Sirri: unlock my club-key backup.\nThis signature seals and opens your clubs' keys in this browser. It is never sent to Sirri's server. Only sign this on Sirri.\nWallet: ${wallet}\nVersion: 1`;
}

const SALT = "sirri-club-backup-v1";
const aad = (wallet: string) => buf(enc.encode(`${SALT}|${wallet}`));

/** The sealing key from the wallet's signature of `unlockMessage`. Not extractable. */
export async function backupKey(unlockSignature: Uint8Array, wallet: string): Promise<CryptoKey> {
  if (unlockSignature.length !== 64) throw new Error("expected a 64-byte signature");
  const ikm = await crypto.subtle.importKey("raw", buf(unlockSignature), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: buf(enc.encode(SALT)), info: buf(enc.encode(wallet)) }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const Plain = z.strictObject({ v: z.literal(1), clubs: z.array(StoredClubSchema).max(100) });

export async function sealBackup(key: CryptoKey, wallet: string, clubs: readonly StoredClub[]): Promise<SealedBackup> {
  const plain = Plain.parse({ v: 1, clubs: [...clubs] });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(wallet) }, key, buf(enc.encode(JSON.stringify(plain)))));
  const sealed = { v: 1 as const, iv: b64u(iv), ct: b64u(ct) };
  if (sealed.ct.length > BACKUP_CT_MAX) throw new Error("too many clubs to back up");
  return sealed;
}

/** The clubs in a backup, or undefined when this key (wallet) can't open it or it was changed. */
export async function openBackup(key: CryptoKey, wallet: string, sealed: SealedBackup): Promise<StoredClub[] | undefined> {
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(fromB64u(sealed.iv)), additionalData: aad(wallet) }, key, buf(fromB64u(sealed.ct)));
    const parsed = Plain.safeParse(JSON.parse(dec.decode(new Uint8Array(plain))));
    return parsed.success ? parsed.data.clubs : undefined;
  } catch {
    return undefined;
  }
}
