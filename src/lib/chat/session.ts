// The chat's members-only gate (task 14). A member signs one plain message; the server checks the
// signature and that the wallet is a member of the club's Squads multisig on chain, then issues a
// session token (HMAC, 12 hours) naming the club and the member. Every read and send checks the
// token AND re-checks membership (cached a minute), so a removed member loses access. Pure apart
// from node:crypto; the routes supply the clock, the verifier and the member list.
import { createHmac, timingSafeEqual } from "node:crypto";
import { accept, refuse, type Result } from "@/core/errors";
import { CHAT_SIGN_WINDOW_SEC, chatSessionMessage } from "@/lib/club/chat";

export const CHAT_SESSION_SEC = 12 * 60 * 60;
const LABEL = "sirri/chat-session/v1";
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface SessionRequest {
  readonly multisig: string;
  readonly member: string;
  readonly issuedAtSec: number;
  readonly signature: Uint8Array;
}

export interface ChatChecks {
  readonly nowSec: number;
  /** Ed25519 over the UTF-8 message, by `member`. */
  readonly verify: (member: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean>;
  /** The multisig's members on chain, or undefined if unreadable (refused: fail closed). */
  /** `wallet` is the one being checked, so a cache can re-read the chain for someone just voted in. */
  readonly members: (multisig: string, wallet?: string) => Promise<readonly string[] | undefined>;
}

export interface Session {
  readonly multisig: string;
  readonly member: string;
  readonly expiresAtSec: number;
}

/** The token key: its own label over the server's quote secret, so it signs nothing else. */
export function sessionKey(serverSecretHex: string): Buffer {
  return createHmac("sha256", Buffer.from(serverSecretHex, "hex")).update(LABEL).digest();
}

const mac = (key: Buffer, payload: string): Buffer => createHmac("sha256", key).update(payload).digest();

export function issueToken(key: Buffer, s: Session): string {
  const payload = Buffer.from(`${s.multisig}.${s.member}.${s.expiresAtSec}`).toString("base64url");
  return `${payload}.${mac(key, payload).toString("base64url")}`;
}

export function readToken(key: Buffer, token: string, nowSec: number): Result<Session> {
  const [payload, tag, extra] = token.split(".");
  if (payload === undefined || tag === undefined || extra !== undefined) return refuse("CHAT_SESSION_INVALID", "not a chat session token");
  const want = mac(key, payload);
  const got = Buffer.from(tag, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return refuse("CHAT_SESSION_INVALID", "the session token wasn't issued by this server");
  const [multisig, member, exp] = Buffer.from(payload, "base64url").toString("utf8").split(".");
  if (multisig === undefined || member === undefined || exp === undefined || !ADDRESS.test(multisig) || !ADDRESS.test(member) || !/^\d{1,12}$/.test(exp)) {
    return refuse("CHAT_SESSION_INVALID", "malformed session");
  }
  const expiresAtSec = Number(exp);
  if (expiresAtSec <= nowSec) return refuse("CHAT_SESSION_EXPIRED", "the chat session has ended; sign again");
  return accept({ multisig, member, expiresAtSec });
}

async function isMember(c: ChatChecks, multisig: string, member: string): Promise<Result<true>> {
  const members = await c.members(multisig, member);
  if (members === undefined) return refuse("CHAT_MEMBERS_UNREADABLE", "couldn't read the club's members on chain");
  if (!members.includes(member)) return refuse("CHAT_NOT_MEMBER", "this wallet is not a member of the club");
  return accept(true);
}

/** Opens a session: fresh signature over the exact message, by a member of the club on chain. */
export async function openSession(r: SessionRequest, key: Buffer, c: ChatChecks): Promise<Result<{ token: string; session: Session }>> {
  if (Math.abs(c.nowSec - r.issuedAtSec) > CHAT_SIGN_WINDOW_SEC) return refuse("CHAT_SESSION_EXPIRED", "the signed message is older than 10 minutes");
  const message = new TextEncoder().encode(chatSessionMessage(r.multisig, r.issuedAtSec));
  if (!(await c.verify(r.member, message, r.signature))) return refuse("CHAT_SESSION_INVALID", "the signature is not this wallet's over this message");
  const member = await isMember(c, r.multisig, r.member);
  if (!member.ok) return member;
  const session = { multisig: r.multisig, member: r.member, expiresAtSec: c.nowSec + CHAT_SESSION_SEC };
  return accept({ token: issueToken(key, session), session });
}

/** Every read and send: a valid, unexpired token whose member is still in the club. */
export async function authorize(token: string, key: Buffer, c: Omit<ChatChecks, "verify">): Promise<Result<Session>> {
  const s = readToken(key, token, c.nowSec);
  if (!s.ok) return s;
  const member = await isMember({ ...c, verify: async () => false }, s.value.multisig, s.value.member);
  if (!member.ok) return member;
  return s;
}
