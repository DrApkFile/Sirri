// The sync session (D21): after one fresh wallet signature the server issues an HMAC token naming
// the wallet, good for 30 days, so later syncs need no signature. It only lets that wallet read and
// replace its own sealed blob, which the server can't open. Pure apart from node:crypto.
import { createHmac, timingSafeEqual } from "node:crypto";
import { accept, refuse, type Result } from "@/core/errors";
import { SYNC_SESSION_SEC, SYNC_WINDOW_SEC, syncOpenMessage } from "./wire";

const LABEL = "sirri/sync-session/v1";
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function syncKey(serverSecretHex: string): Buffer {
  return createHmac("sha256", Buffer.from(serverSecretHex, "hex")).update(LABEL).digest();
}

const mac = (key: Buffer, payload: string): Buffer => createHmac("sha256", key).update(payload).digest();

export function issueSyncToken(key: Buffer, wallet: string, nowSec: number): { token: string; expiresAtSec: number } {
  const expiresAtSec = nowSec + SYNC_SESSION_SEC;
  const payload = Buffer.from(`sync.${wallet}.${expiresAtSec}`).toString("base64url");
  return { token: `${payload}.${mac(key, payload).toString("base64url")}`, expiresAtSec };
}

export function readSyncToken(key: Buffer, token: string, nowSec: number): Result<{ wallet: string; expiresAtSec: number }> {
  const [payload, tag, extra] = token.split(".");
  if (payload === undefined || tag === undefined || extra !== undefined) return refuse("SYNC_SESSION_INVALID", "not a sync token");
  const want = mac(key, payload);
  const got = Buffer.from(tag, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return refuse("SYNC_SESSION_INVALID", "the sync token wasn't issued by this server");
  const [kind, wallet, exp] = Buffer.from(payload, "base64url").toString("utf8").split(".");
  if (kind !== "sync" || wallet === undefined || exp === undefined || !ADDRESS.test(wallet) || !/^\d{1,12}$/.test(exp)) return refuse("SYNC_SESSION_INVALID", "malformed sync token");
  if (Number(exp) <= nowSec) return refuse("SYNC_SESSION_EXPIRED", "the sync session has ended; sign again");
  return accept({ wallet, expiresAtSec: Number(exp) });
}

/** The "open sync" request: fresh and signed by the wallet it names. */
export async function checkSyncOpen(
  r: { wallet: string; issuedAtSec: number; signature: Uint8Array },
  c: { nowSec: number; verify: (wallet: string, message: Uint8Array, signature: Uint8Array) => Promise<boolean> },
): Promise<Result<string>> {
  if (Math.abs(c.nowSec - r.issuedAtSec) > SYNC_WINDOW_SEC) return refuse("SYNC_STALE", "the signed request is older than 10 minutes");
  if (!(await c.verify(r.wallet, new TextEncoder().encode(syncOpenMessage(r.wallet, r.issuedAtSec)), r.signature))) return refuse("SYNC_UNSIGNED", "the signature is not this wallet's");
  return accept(r.wallet);
}
