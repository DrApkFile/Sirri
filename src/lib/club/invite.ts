// The club key (32-byte seed) lives only in the invite link's #fragment and in members'
// browsers. Browsers never send a fragment to a server. `assertNoClubKey` is the last
// check before any request leaves the page (see `src/lib/club/apiFetch.ts`).
import { accept, refuse, type Result } from "@/core/errors";

export interface Invite {
  readonly multisig: string;
  readonly seed: Uint8Array; // 32 bytes
  readonly name: string;
  readonly theme: string;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function inviteUrl(origin: string, invite: Invite): string {
  if (invite.seed.length !== 32) throw new RangeError("club key seed must be 32 bytes");
  if (!BASE58.test(invite.multisig)) throw new RangeError("multisig is not a base58 address");
  const frag = new URLSearchParams({ k: toBase64Url(invite.seed), n: invite.name, t: invite.theme });
  return `${origin}/join/${invite.multisig}#${frag.toString()}`;
}

/** Parses `/join/<multisig>` plus `location.hash`. */
export function parseInvite(multisig: string, hash: string): Result<Invite> {
  if (!BASE58.test(multisig)) return refuse("INVITE_MALFORMED", "the club address in the link is not valid");
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const k = params.get("k");
  if (k === null) return refuse("INVITE_MALFORMED", "the link has no club key; ask for the full link");
  const seed = fromBase64Url(k);
  if (seed === null || seed.length !== 32) return refuse("INVITE_MALFORMED", "the club key in the link is damaged");
  return accept({ multisig, seed, name: params.get("n") ?? "Unnamed club", theme: params.get("t") ?? "" });
}

/**
 * Throws if `text` contains the key in any encoding we use or that a careless caller
 * might: base64url, base64, hex, or a JSON byte array.
 */
export function assertNoClubKey(text: string, seed: Uint8Array): void {
  for (const form of keyForms(seed)) {
    if (text.includes(form)) throw new ClubKeyLeakError();
  }
}

export class ClubKeyLeakError extends Error {
  readonly code = "CLUB_KEY_LEAK" as const;
  constructor() {
    super("refused to send a request that contains the club key");
    this.name = "ClubKeyLeakError";
  }
}

function keyForms(seed: Uint8Array): string[] {
  const b64 = toBase64(seed);
  return [
    toBase64Url(seed),
    b64,
    b64.replace(/=+$/, ""),
    Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join(""),
    JSON.stringify(Array.from(seed)),
    Array.from(seed).join(","),
  ];
}

// btoa/atob, not Buffer: this file runs in the browser too.
function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  // 32 bytes are exactly 43 base64url characters; anything else would make atob throw.
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null;
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
