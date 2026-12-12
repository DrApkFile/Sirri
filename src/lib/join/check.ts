// Who may ask to join, and who may hand over a key (D20). Pure: the signature check and the
// member list are passed in, so the routes and the browsers run the same rules.
import { accept, refuse, type Result } from "@/core/errors";
import { handoverMessage, joinMessage, JOIN_WINDOW_SEC, sealedHash, type JoinAsk, type SealedKey } from "./wire";

type Verify = (wallet: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean>;
const enc = new TextEncoder();

export interface SignedAsk extends JoinAsk {
  readonly signature: Uint8Array;
}

/**
 * A join request: fresh, signed by the joining wallet over its box key, for a listed club that
 * says it takes requests, from a wallet that isn't a member yet. `fresh` is false when a member's
 * browser re-checks an older request, where only the signature matters.
 */
export async function checkJoinAsk(
  a: SignedAsk,
  c: { nowSec: number; verify: Verify; open: boolean; members: readonly string[]; fresh?: boolean },
): Promise<Result<SignedAsk>> {
  if (!c.open) return refuse("JOIN_CLOSED", "the club isn't listed as open to join");
  if (c.fresh !== false && Math.abs(c.nowSec - a.issuedAtSec) > JOIN_WINDOW_SEC) return refuse("JOIN_STALE", "the signed request is older than 10 minutes");
  if (c.members.includes(a.wallet)) return refuse("JOIN_ALREADY_MEMBER", "this wallet is already a member");
  if (!(await c.verify(a.wallet, enc.encode(joinMessage(a)), a.signature))) return refuse("JOIN_UNSIGNED", "the signature is not this wallet's over this request");
  return accept(a);
}

export interface SignedHandover {
  readonly multisig: string;
  readonly wallet: string;
  readonly by: string;
  readonly issuedAtSec: number;
  readonly sealed: SealedKey;
  readonly signature: Uint8Array;
}

/**
 * A key hand-over: signed by a current member over the exact sealed box, for a wallet the club
 * has already voted in. The server checks it before storing; the joiner checks it before opening,
 * so a server can't slip in a key of its own making.
 */
export async function checkHandover(h: SignedHandover, c: { nowSec?: number; verify: Verify; members: readonly string[] }): Promise<Result<SignedHandover>> {
  if (!c.members.includes(h.by)) return refuse("JOIN_NOT_MEMBER", "the key was not sent by a member of the club");
  if (!c.members.includes(h.wallet)) return refuse("JOIN_NOT_MEMBER", "the club hasn't voted this wallet in yet");
  if (h.by === h.wallet) return refuse("JOIN_NOT_MEMBER", "a wallet can't send the key to itself");
  if (c.nowSec !== undefined && Math.abs(c.nowSec - h.issuedAtSec) > JOIN_WINDOW_SEC) return refuse("JOIN_STALE", "the signed hand-over is older than 10 minutes");
  const text = handoverMessage({ multisig: h.multisig, wallet: h.wallet, by: h.by, issuedAtSec: h.issuedAtSec, sealedHash: await sealedHash(h.sealed) });
  if (!(await c.verify(h.by, enc.encode(text), h.signature))) return refuse("JOIN_UNSIGNED", "the hand-over isn't signed by the member it names");
  return accept(h);
}
