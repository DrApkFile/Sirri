// Sealing the synced data (D21). The key comes from the wallet's signature of a fixed text
// (deterministic Ed25519, RFC 8032, so the same wallet gets the same key on any device), through
// HKDF-SHA256, exactly as the D18 backup did, so backups made before open with it. The signature
// never leaves the browser. Data is gzipped, then sealed with AES-256-GCM bound to the wallet.
import { z } from "zod";
import { SealedVault, SYNC_CT_MAX } from "./wire";
import type { Snapshot } from "./merge";
import { StoredClubSchema } from "@/lib/club/store";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;
const SALT = "sirri-club-backup-v1"; // kept from D18 so older backups still open
const aad = (wallet: string) => buf(enc.encode(`${SALT}|${wallet}`));

export function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64u(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** The fixed text the wallet signs to make the sealing key. Unchanged from D18. Never sent anywhere. */
export function unlockMessage(wallet: string): string {
  return `Sirri: unlock my club-key backup.\nThis signature seals and opens your clubs' keys in this browser. It is never sent to Sirri's server. Only sign this on Sirri.\nWallet: ${wallet}\nVersion: 1`;
}

/** The 32-byte sealing key from the unlock signature. This device keeps it so syncing needs no new signature. */
export async function vaultKeyBytes(unlockSignature: Uint8Array, wallet: string): Promise<Uint8Array> {
  if (unlockSignature.length !== 64) throw new Error("expected a 64-byte signature");
  const ikm = await crypto.subtle.importKey("raw", buf(unlockSignature), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(enc.encode(SALT)), info: buf(enc.encode(wallet)) }, ikm, 256));
}

export function vaultKey(bytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", buf(bytes), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([buf(data)]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

const Plain = z.strictObject({ v: z.literal(2), data: z.record(z.string().max(200), z.string()) });
const OldPlain = z.strictObject({ v: z.literal(1), clubs: z.array(StoredClubSchema).max(100) });

export async function sealVault(key: CryptoKey, wallet: string, data: Snapshot): Promise<Extract<SealedVault, { v: 2 }>> {
  const packed = await pipe(enc.encode(JSON.stringify(Plain.parse({ v: 2, data: { ...data } }))), new CompressionStream("gzip"));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(wallet) }, key, buf(packed)));
  const sealed = { v: 2 as const, iv: b64u(iv), ct: b64u(ct) };
  if (sealed.ct.length > SYNC_CT_MAX) throw new Error("there is too much to sync");
  return sealed;
}

/** The synced values, or undefined when this wallet's key can't open it or it was changed. A D18 backup becomes its clubs. */
export async function openVault(key: CryptoKey, wallet: string, sealed: SealedVault): Promise<Record<string, string> | undefined> {
  try {
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(fromB64u(sealed.iv)), additionalData: aad(wallet) }, key, buf(fromB64u(sealed.ct))));
    if (sealed.v === 1) {
      const old = OldPlain.safeParse(JSON.parse(dec.decode(plain)));
      return old.success ? { "sirri.clubs.v1": JSON.stringify(old.data.clubs) } : undefined;
    }
    const parsed = Plain.safeParse(JSON.parse(dec.decode(await pipe(plain, new DecompressionStream("gzip")))));
    return parsed.success ? parsed.data.data : undefined;
  } catch {
    return undefined;
  }
}
