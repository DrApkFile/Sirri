// Joining an open club (task 24 step 5, D20): the texts wallets sign and the shapes that travel.
// Server-safe: no browser APIs. The club key never appears here; it travels only inside a sealed
// box that the joining browser alone can open.
import { z } from "zod";

/** How long a signed join request or key hand-over stays fresh. */
export const JOIN_WINDOW_SEC = 600;
/** Waiting requests per club, so a flood can't grow a row without bound. */
export const MAX_REQUESTS = 50;
/** A request nobody answered is dropped after two weeks. */
export const REQUEST_KEEP_SEC = 14 * 86_400;

/** An X25519 public key: 32 bytes, base64url without padding. */
export const BOX_KEY = /^[A-Za-z0-9_-]{43}$/;
/** SHA-256 of the joiner's private ticket, hex. The ticket lets only that browser read its answer. */
export const TICKET_HASH = /^[a-f0-9]{64}$/;
/** The ticket itself: 32 random bytes, base64url. */
export const TICKET = /^[A-Za-z0-9_-]{43}$/;

/** The club key sealed to the joiner's box key. `ct` holds the invite fragment (k, n, t). */
export const SealedKey = z.strictObject({
  v: z.literal(1),
  epk: z.string().regex(BOX_KEY),
  iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  ct: z.string().regex(/^[A-Za-z0-9_-]{24,1400}$/),
});
export type SealedKey = z.infer<typeof SealedKey>;

export interface JoinAsk {
  readonly multisig: string;
  readonly wallet: string;
  readonly boxKey: string;
  readonly ticketHash: string;
  readonly issuedAtSec: number;
}

/** What the joining wallet signs. Binding the box key stops a server from swapping in its own. */
export function joinMessage(a: JoinAsk): string {
  return [
    "Sirri: ask to join a club",
    `Club: ${a.multisig}`,
    `Wallet: ${a.wallet}`,
    `Box key: ${a.boxKey}`,
    `Ticket: ${a.ticketHash}`,
    `Issued: ${a.issuedAtSec}`,
  ].join("\n");
}

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export const sealedHash = (s: SealedKey): Promise<string> => sha256Hex(`${s.v}|${s.epk}|${s.iv}|${s.ct}`);

export interface Handover {
  readonly multisig: string;
  readonly wallet: string;
  readonly by: string;
  readonly sealedHash: string;
  readonly issuedAtSec: number;
}

/** What the member who passes the key signs, so the joiner can tell the key came from a member. */
export function handoverMessage(h: Handover): string {
  return [
    "Sirri: send the club key to a new member",
    `Club: ${h.multisig}`,
    `New member: ${h.wallet}`,
    `Sent by: ${h.by}`,
    `Sealed key: ${h.sealedHash}`,
    `Issued: ${h.issuedAtSec}`,
  ].join("\n");
}
