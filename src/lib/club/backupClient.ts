"use client";
// Back up this browser's clubs, or bring them back on another device (D18). Two wallet
// signatures each time: the fixed unlock text (kept in this function, never sent) makes the
// sealing key; a timestamped request proves to the server that the wallet is asking.
import { apiFetch } from "./apiFetch";
import { backupKey, blobHash, fromB64u, openBackup, requestMessage, sealBackup, SealedBackup, unlockMessage, type BackupAction } from "./backup";
import { loadClubs, mergeClubs } from "./store";

type Sign = (message: Uint8Array) => Promise<Uint8Array>;
const enc = new TextEncoder();
const b64 = (sig: Uint8Array) => btoa(String.fromCharCode(...sig));
const now = () => Math.floor(Date.now() / 1000);

export type BackupResult =
  | { ok: true; clubs: number; savedAtSec?: number }
  | { ok: false; reason: "no-clubs" | "not-found" | "cant-open" | "server"; status?: number; code?: unknown };

/** Every club key this browser holds: none may appear in a request (apiFetch checks, A10). */
const seeds = () => loadClubs().map((c) => fromB64u(c.seedB64u));

async function send(action: BackupAction, wallet: string, signMessage: Sign, backup?: SealedBackup): Promise<Response> {
  const issuedAtSec = now();
  const hash = backup === undefined ? undefined : await blobHash(backup);
  const signature = await signMessage(enc.encode(requestMessage({ action, wallet, issuedAtSec, ...(hash === undefined ? {} : { blobHash: hash }) })));
  return apiFetch("/api/backup", { method: "POST", json: { action, wallet, issuedAtSec, signature: b64(signature), ...(backup === undefined ? {} : { backup }) } }, seeds());
}

async function failure(res: Response): Promise<BackupResult> {
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  return { ok: false, reason: res.status === 404 ? "not-found" : "server", status: res.status, code: body.error };
}

export async function backUpClubs(wallet: string, signMessage: Sign): Promise<BackupResult> {
  const clubs = loadClubs();
  if (clubs.length === 0) return { ok: false, reason: "no-clubs" };
  const key = await backupKey(await signMessage(enc.encode(unlockMessage(wallet))), wallet);
  const sealed = await sealBackup(key, wallet, clubs);
  const res = await send("put", wallet, signMessage, sealed);
  return res.ok ? { ok: true, clubs: clubs.length } : failure(res);
}

export async function restoreClubs(wallet: string, signMessage: Sign): Promise<BackupResult> {
  const res = await send("get", wallet, signMessage);
  if (!res.ok) return failure(res);
  const body = (await res.json()) as { backup?: unknown; savedAtSec?: unknown };
  const sealed = SealedBackup.safeParse(body.backup);
  if (!sealed.success) return { ok: false, reason: "server", status: res.status };
  const key = await backupKey(await signMessage(enc.encode(unlockMessage(wallet))), wallet);
  const clubs = await openBackup(key, wallet, sealed.data);
  if (clubs === undefined) return { ok: false, reason: "cant-open" };
  const added = mergeClubs(clubs);
  return { ok: true, clubs: added, ...(typeof body.savedAtSec === "number" ? { savedAtSec: body.savedAtSec } : {}) };
}

export async function deleteBackup(wallet: string, signMessage: Sign): Promise<BackupResult> {
  const res = await send("delete", wallet, signMessage);
  return res.ok ? { ok: true, clubs: 0 } : failure(res);
}
