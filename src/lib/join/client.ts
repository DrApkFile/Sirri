// The browser side of joining an open club (D20). The joiner keeps its box private key and ticket
// in this browser only. A member's browser re-checks the joiner's signature, then seals the club
// key to the joiner's box key and signs the exact box. Every call goes through apiFetch.
import { z } from "zod";
import { PublicKey, type Connection } from "@solana/web3.js";
import * as multisigSdk from "@sqds/multisig";
import { accept, refuse, type RefusalCode, type Result } from "@/core/errors";
import { apiFetch } from "@/lib/club/apiFetch";
import { inviteUrl, toBase64Url as seedB64u } from "@/lib/club/invite";
import { saveClub, type StoredClub } from "@/lib/club/store";
import { verifyWalletSignature } from "@/lib/community/verify";
import { boxSupported, fromBase64Url, makeBox, openKey, sealKey, toBase64Url } from "./box";
import { checkHandover, checkJoinAsk } from "./check";
import { handoverMessage, joinMessage, sealedHash, SealedKey, sha256Hex } from "./wire";

type Sign = (message: Uint8Array) => Promise<Uint8Array>;
const enc = new TextEncoder();
const nowSec = () => Math.floor(Date.now() / 1000);
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const Saved = z.object({ boxPub: z.string(), boxPriv: z.string(), ticket: z.string(), askedAtSec: z.number().int() });
type Saved = z.infer<typeof Saved>;
const savedKey = (multisig: string, wallet: string) => `sirri.join.${multisig}.${wallet}`;

export function savedJoin(multisig: string, wallet: string): Saved | undefined {
  try {
    const raw = localStorage.getItem(savedKey(multisig, wallet));
    const parsed = raw === null ? undefined : Saved.safeParse(JSON.parse(raw));
    return parsed?.success === true ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const forget = (multisig: string, wallet: string) => localStorage.removeItem(savedKey(multisig, wallet));

async function reply(res: Response): Promise<Result<unknown>> {
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return accept(body);
  const b = body as { error?: unknown; detail?: unknown } | undefined;
  const code = (typeof b?.error === "string" ? b.error : "JOIN_INVALID") as RefusalCode;
  return refuse(code, typeof b?.detail === "string" ? b.detail : `the server answered ${res.status}`);
}

async function chainMembers(connection: Connection, multisig: string): Promise<string[]> {
  const ms = await multisigSdk.accounts.Multisig.fromAccountAddress(connection, new PublicKey(multisig));
  return ms.members.map((m) => m.key.toBase58());
}

/** The joiner: makes a box key and ticket, keeps them here, and sends a signed request. */
export async function askToJoin(multisig: string, wallet: string, sign: Sign): Promise<Result<true>> {
  if (!(await boxSupported())) return refuse("JOIN_UNSUPPORTED", "this browser has no X25519 in WebCrypto");
  const box = await makeBox();
  const ticket = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const ticketHash = await sha256Hex(ticket);
  const issuedAtSec = nowSec();
  const signature = await sign(enc.encode(joinMessage({ multisig, wallet, boxKey: box.publicKey, ticketHash, issuedAtSec })));
  localStorage.setItem(savedKey(multisig, wallet), JSON.stringify({ boxPub: box.publicKey, boxPriv: box.privateKey, ticket, askedAtSec: issuedAtSec } satisfies Saved));
  const res = await apiFetch("/api/join/request", { method: "POST", json: { multisig, wallet, boxKey: box.publicKey, ticketHash, issuedAtSec, signature: b64(signature) } }, []);
  const r = await reply(res);
  if (!r.ok) {
    forget(multisig, wallet);
    return r;
  }
  return accept(true);
}

export async function withdrawJoin(multisig: string, wallet: string): Promise<void> {
  const saved = savedJoin(multisig, wallet);
  if (saved !== undefined) await apiFetch("/api/join/status", { method: "POST", json: { action: "withdraw", multisig, wallet, ticket: saved.ticket } }, []).catch(() => undefined);
  forget(multisig, wallet);
}

const Handover = z.object({ sealed: SealedKey, by: z.string(), issuedAtSec: z.number().int(), signature: z.string() });
const Status = z.object({ askedAtSec: z.number().int(), handover: Handover.nullable() });

export type JoinState = { kind: "none" } | { kind: "waiting"; askedAtSec: number } | { kind: "joined"; name: string } | { kind: "refused"; code: RefusalCode; detail: string };

/**
 * The joiner: reads its request. When a member has sent the key, checks that a member on chain
 * signed that exact box and that this wallet is now a member, opens it, and saves the club here.
 */
export async function checkMyJoin(connection: Connection, multisig: string, wallet: string, origin: string): Promise<JoinState> {
  const saved = savedJoin(multisig, wallet);
  if (saved === undefined) return { kind: "none" };
  const r = await reply(await apiFetch("/api/join/status", { method: "POST", json: { action: "read", multisig, wallet, ticket: saved.ticket } }, []));
  if (!r.ok) {
    if (r.code === "JOIN_NOT_FOUND") forget(multisig, wallet);
    return r.code === "JOIN_NOT_FOUND" ? { kind: "none" } : { kind: "refused", code: r.code, detail: r.detail };
  }
  const status = Status.safeParse(r.value);
  if (!status.success) return { kind: "refused", code: "JOIN_INVALID", detail: "the server's answer was malformed" };
  const h = status.data.handover;
  if (h === null) return { kind: "waiting", askedAtSec: status.data.askedAtSec };
  const sig = Uint8Array.from(atob(h.signature), (c) => c.charCodeAt(0));
  const members = await chainMembers(connection, multisig);
  const checked = await checkHandover({ multisig, wallet, by: h.by, issuedAtSec: h.issuedAtSec, sealed: h.sealed, signature: sig }, { verify: verifyWalletSignature, members });
  if (!checked.ok) return { kind: "refused", code: checked.code, detail: checked.detail };
  const opened = await openKey(h.sealed, { publicKey: saved.boxPub, privateKey: saved.boxPriv }, multisig, wallet);
  if (!opened.ok) return { kind: "refused", code: opened.code, detail: opened.detail };
  const invite = opened.value;
  const [vault] = multisigSdk.getVaultPda({ multisigPda: new PublicKey(multisig), index: 0 });
  const stored = saveClub({ multisig, vault: vault.toBase58(), seedB64u: seedB64u(invite.seed), name: invite.name, theme: invite.theme, inviteUrl: inviteUrl(origin, invite) });
  if (!stored) return { kind: "refused", code: "JOIN_INVALID", detail: "this browser wouldn't save the club; free some storage and check again" };
  await withdrawJoin(multisig, wallet); // the sealed box has done its job
  return { kind: "joined", name: invite.name };
}

export interface JoinRequestRow {
  readonly wallet: string;
  readonly boxKey: string;
  readonly ticketHash: string;
  readonly issuedAtSec: number;
  readonly signature: string;
  readonly askedAtSec: number;
  readonly keySent: boolean;
}

const List = z.object({
  requests: z.array(z.object({ wallet: z.string(), boxKey: z.string(), ticketHash: z.string(), issuedAtSec: z.number().int(), signature: z.string(), askedAtSec: z.number().int(), keySent: z.boolean() })),
});

/** A member: the club's waiting requests, each kept only if its signature checks out in this browser. */
export async function listJoinRequests(multisig: string, token: string, seed: Uint8Array): Promise<Result<JoinRequestRow[]>> {
  const r = await reply(await apiFetch("/api/join/list", { method: "POST", json: { token } }, [seed]));
  if (!r.ok) return r;
  const parsed = List.safeParse(r.value);
  if (!parsed.success) return refuse("JOIN_INVALID", "the server's answer was malformed");
  const checked: JoinRequestRow[] = [];
  for (const row of parsed.data.requests) {
    const sig = Uint8Array.from(atob(row.signature), (c) => c.charCodeAt(0));
    const ok = await checkJoinAsk({ multisig, wallet: row.wallet, boxKey: row.boxKey, ticketHash: row.ticketHash, issuedAtSec: row.issuedAtSec, signature: sig }, { nowSec: 0, fresh: false, open: true, members: [], verify: verifyWalletSignature });
    if (ok.ok) checked.push(row); // a row the wallet didn't sign is dropped, never shown
  }
  return accept(checked);
}

/** A member: seals the club key to a voted-in wallet's box key, signs the box, and sends it. */
export async function sendKey(connection: Connection, club: StoredClub, seed: Uint8Array, request: JoinRequestRow, me: string, sign: Sign): Promise<Result<true>> {
  const members = await chainMembers(connection, club.multisig);
  if (!members.includes(me)) return refuse("JOIN_NOT_MEMBER", "your wallet isn't a member of this club");
  if (!members.includes(request.wallet)) return refuse("JOIN_NOT_MEMBER", "the club hasn't voted this wallet in yet");
  if (fromBase64Url(request.boxKey)?.length !== 32) return refuse("JOIN_INVALID", "the request's box key is damaged");
  const sealed = await sealKey({ multisig: club.multisig, seed, name: club.name, theme: club.theme }, request.boxKey, request.wallet);
  const issuedAtSec = nowSec();
  const text = handoverMessage({ multisig: club.multisig, wallet: request.wallet, by: me, issuedAtSec, sealedHash: await sealedHash(sealed) });
  const signature = await sign(enc.encode(text));
  const r = await reply(await apiFetch("/api/join/key", { method: "POST", json: { multisig: club.multisig, wallet: request.wallet, by: me, issuedAtSec, sealed, signature: b64(signature) } }, [seed]));
  return r.ok ? accept(true) : r;
}
