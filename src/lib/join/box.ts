// The sealed box that carries a club key to a new member (D20). The joining browser makes an
// X25519 key pair and keeps the private half in its own storage. A member's browser seals the
// invite fragment to the public half: a fresh X25519 key, ECDH, HKDF-SHA256, then AES-256-GCM with
// the club, the new wallet and both public keys as associated data. Sirri's server only ever
// stores the sealed box, which it has no key to open. WebCrypto only; nothing to install.
import { accept, refuse, type Result } from "@/core/errors";
import { parseInvite, toBase64Url as seedText, type Invite } from "@/lib/club/invite";
import { BOX_KEY, SealedKey } from "./wire";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;
const SALT = "sirri-join-v1";

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{1,4000}$/.test(text) || text.length % 4 === 1) return null;
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export interface BoxPair {
  readonly publicKey: string; // base64url, 32 bytes
  readonly privateKey: string; // base64url PKCS#8
}

/** False on a browser without X25519 in WebCrypto; joining then refuses rather than fall back. */
export async function boxSupported(): Promise<boolean> {
  try {
    await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
    return true;
  } catch {
    return false;
  }
}

async function pair(): Promise<CryptoKeyPair> {
  return (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
}

export async function makeBox(): Promise<BoxPair> {
  const kp = await pair();
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const priv = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  return { publicKey: toBase64Url(pub), privateKey: toBase64Url(priv) };
}

const context = (multisig: string, wallet: string, epk: string, boxKey: string) => `${SALT}|${multisig}|${wallet}|${epk}|${boxKey}`;

async function aesKey(priv: CryptoKey, peerRaw: Uint8Array, info: string): Promise<CryptoKey> {
  const peer = await crypto.subtle.importKey("raw", buf(peerRaw), { name: "X25519" }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: peer }, priv, 256);
  const hk = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode(SALT), info: enc.encode(info) }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** A member's browser: seals the club's invite fragment to the joiner's box key. */
export async function sealKey(invite: Invite, boxKey: string, wallet: string): Promise<SealedKey> {
  const peer = BOX_KEY.test(boxKey) ? fromBase64Url(boxKey) : null;
  if (peer === null || peer.length !== 32) throw new RangeError("the box key is not a 32-byte X25519 key");
  const eph = await pair();
  const epk = toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey)));
  const info = context(invite.multisig, wallet, epk, boxKey);
  const key = await aesKey(eph.privateKey, peer, info);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  if (invite.seed.length !== 32) throw new RangeError("club key seed must be 32 bytes");
  const fragment = new URLSearchParams({ k: seedText(invite.seed), n: invite.name, t: invite.theme }).toString();
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: enc.encode(info) }, key, enc.encode(fragment)));
  return { v: 1, epk, iv: toBase64Url(iv), ct: toBase64Url(ct) };
}

/** The joining browser: opens the box with its private key. Anything off is a refusal, never a guess. */
export async function openKey(sealed: SealedKey, box: BoxPair, multisig: string, wallet: string): Promise<Result<Invite>> {
  const shape = SealedKey.safeParse(sealed);
  if (!shape.success) return refuse("JOIN_INVALID", "the sealed key is damaged");
  const priv = fromBase64Url(box.privateKey);
  const epk = fromBase64Url(sealed.epk);
  const iv = fromBase64Url(sealed.iv);
  const ct = fromBase64Url(sealed.ct);
  if (priv === null || epk === null || iv === null || ct === null) return refuse("JOIN_INVALID", "the sealed key is damaged");
  let fragment: string;
  try {
    const own = await crypto.subtle.importKey("pkcs8", buf(priv), { name: "X25519" }, false, ["deriveBits"]);
    const info = context(multisig, wallet, sealed.epk, box.publicKey);
    const key = await aesKey(own, epk, info);
    fragment = dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(iv), additionalData: enc.encode(info) }, key, buf(ct)));
  } catch {
    return refuse("JOIN_INVALID", "the sealed key doesn't open with this browser's box key");
  }
  const invite = parseInvite(multisig, fragment);
  return invite.ok ? accept(invite.value) : refuse("JOIN_INVALID", "the sealed key holds no club key");
}
