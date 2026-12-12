"use client";
// The browser side of automatic sync (D21). Turning it on asks the wallet for two signatures: the
// fixed unlock text (makes the sealing key here; never sent) and a timestamped request that gets a
// 30-day sync pass from the server. After that, syncing needs no signature: this device reads the
// sealed blob, merges it with what it has, and saves the result sealed. Every call goes through
// apiFetch, with the club keys and the sealing key itself as guards.
import { z } from "zod";
import { apiFetch } from "@/lib/club/apiFetch";
import { loadClubs } from "@/lib/club/store";
import { isSynced, merge3, sameSnapshot, type Snapshot } from "./merge";
import { b64u, fromB64u, openVault, sealVault, unlockMessage, vaultKey, vaultKeyBytes } from "./vault";
import { SealedVault, syncOpenMessage } from "./wire";

type Sign = (message: Uint8Array) => Promise<Uint8Array>;
const enc = new TextEncoder();
const nowSec = () => Math.floor(Date.now() / 1000);
const b64 = (sig: Uint8Array) => btoa(String.fromCharCode(...sig));

/** Fired on window after a sync changed this browser's stored values; detail lists the keys. */
export const SYNCED_EVENT = "sirri:synced";
/** Fired on window whenever this device's sync status changes. */
export const SYNC_STATUS_EVENT = "sirri:sync-status";

const State = z.object({
  key: z.string(),
  token: z.string(),
  expiresAtSec: z.number().int(),
  version: z.number().int(),
  base: z.record(z.string(), z.string()),
  syncedAtSec: z.number().int(),
});
type State = z.infer<typeof State>;
const stateKey = (wallet: string) => `sirri.sync.${wallet}`;
const offKey = (wallet: string) => `sirri.sync.off.${wallet}`;

function readState(wallet: string): State | undefined {
  try {
    const raw = localStorage.getItem(stateKey(wallet));
    const parsed = raw === null ? undefined : State.safeParse(JSON.parse(raw));
    return parsed?.success === true ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function writeState(wallet: string, s: State): void {
  localStorage.setItem(stateKey(wallet), JSON.stringify(s));
  window.dispatchEvent(new Event(SYNC_STATUS_EVENT));
}

export type SyncStatus = { kind: "on"; syncedAtSec: number; passEndsAtSec: number } | { kind: "off"; declined: boolean };

export function syncStatus(wallet: string): SyncStatus {
  const s = readState(wallet);
  if (s !== undefined) return { kind: "on", syncedAtSec: s.syncedAtSec, passEndsAtSec: s.expiresAtSec };
  return { kind: "off", declined: localStorage.getItem(offKey(wallet)) !== null };
}

/** Every synced value this browser holds right now. */
export function localSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k === null || !isSynced(k)) continue;
    const v = localStorage.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

function apply(next: Snapshot, current: Snapshot): string[] {
  const changed: string[] = [];
  for (const [k, v] of Object.entries(next)) {
    if (current[k] === v) continue;
    localStorage.setItem(k, v);
    changed.push(k);
  }
  for (const k of Object.keys(current)) {
    if (next[k] !== undefined) continue;
    localStorage.removeItem(k);
    changed.push(k);
  }
  if (changed.length > 0) window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: changed }));
  return changed;
}

/** What may never appear in a request: every club key here, and the sealing key. */
function guards(keyBytes?: Uint8Array): Uint8Array[] {
  const seeds = loadClubs().map((c) => fromB64u(c.seedB64u));
  return keyBytes === undefined ? seeds : [...seeds, keyBytes];
}

async function call(json: unknown, keyBytes?: Uint8Array): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const res = await apiFetch("/api/sync", { method: "POST", json }, guards(keyBytes));
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

export type SyncResult =
  | { kind: "synced"; changed: string[] }
  | { kind: "needs-signature" }
  | { kind: "cant-open" }
  | { kind: "off" }
  | { kind: "failed"; code: string | undefined; status: number };

const Got = z.object({ sealed: SealedVault.nullable(), version: z.number().int() });

/** Reads the sealed copy, merges it with this browser, applies the result here and saves it sealed. */
export async function syncNow(wallet: string): Promise<SyncResult> {
  const s = readState(wallet);
  if (s === undefined) return { kind: "off" };
  if (s.expiresAtSec <= nowSec() + 60) return { kind: "needs-signature" };
  const keyBytes = fromB64u(s.key);
  const key = await vaultKey(keyBytes);
  for (let attempt = 0; attempt < 3; attempt++) {
    const got = await call({ action: "get", token: s.token }, keyBytes);
    if (!got.ok) return got.status === 401 ? { kind: "needs-signature" } : { kind: "failed", code: typeof got.body.error === "string" ? got.body.error : undefined, status: got.status };
    const parsed = Got.safeParse(got.body);
    if (!parsed.success) return { kind: "failed", code: undefined, status: got.status };
    let remote: Snapshot = {};
    if (parsed.data.sealed !== null) {
      const opened = await openVault(key, wallet, parsed.data.sealed);
      if (opened === undefined) return { kind: "cant-open" };
      remote = opened;
    }
    const local = localSnapshot();
    const merged = merge3(s.base, local, remote);
    const changed = apply(merged, local);
    let version = parsed.data.version;
    if (!sameSnapshot(merged, remote) || parsed.data.sealed?.v === 1) {
      const put = await call({ action: "put", token: s.token, sealed: await sealVault(key, wallet, merged), ifVersion: version }, keyBytes);
      if (put.status === 409) {
        s.base = merged; // what this device now holds; the next read merges the other device's save
        continue;
      }
      if (!put.ok) return put.status === 401 ? { kind: "needs-signature" } : { kind: "failed", code: typeof put.body.error === "string" ? put.body.error : undefined, status: put.status };
      version = typeof put.body.version === "number" ? put.body.version : version + 1;
    }
    writeState(wallet, { ...s, base: merged, version, syncedAtSec: nowSec() });
    return { kind: "synced", changed };
  }
  return { kind: "failed", code: "SYNC_CONFLICT", status: 409 };
}

async function openPass(wallet: string, sign: Sign, keyBytes: Uint8Array): Promise<{ token: string; expiresAtSec: number } | SyncResult> {
  const issuedAtSec = nowSec();
  const signature = await sign(enc.encode(syncOpenMessage(wallet, issuedAtSec)));
  const r = await call({ action: "open", wallet, issuedAtSec, signature: b64(signature) }, keyBytes);
  if (!r.ok || typeof r.body.token !== "string" || typeof r.body.expiresAtSec !== "number") return { kind: "failed", code: typeof r.body.error === "string" ? r.body.error : undefined, status: r.status };
  return { token: r.body.token, expiresAtSec: r.body.expiresAtSec };
}

/** Turns sync on for this wallet on this device: two signatures, then a first sync. */
export async function enableSync(wallet: string, sign: Sign): Promise<SyncResult> {
  const keyBytes = await vaultKeyBytes(await sign(enc.encode(unlockMessage(wallet))), wallet);
  const pass = await openPass(wallet, sign, keyBytes);
  if ("kind" in pass) return pass;
  localStorage.removeItem(offKey(wallet));
  writeState(wallet, { key: b64u(keyBytes), token: pass.token, expiresAtSec: pass.expiresAtSec, version: 0, base: {}, syncedAtSec: 0 });
  return syncNow(wallet);
}

/** A new 30-day pass when the old one ran out: one signature. */
export async function renewSync(wallet: string, sign: Sign): Promise<SyncResult> {
  const s = readState(wallet);
  if (s === undefined) return { kind: "off" };
  const pass = await openPass(wallet, sign, fromB64u(s.key));
  if ("kind" in pass) return pass;
  writeState(wallet, { ...s, token: pass.token, expiresAtSec: pass.expiresAtSec });
  return syncNow(wallet);
}

/** Stops syncing on this device; this browser keeps what it has. Remembers not to ask again. */
export function turnOffHere(wallet: string): void {
  localStorage.removeItem(stateKey(wallet));
  localStorage.setItem(offKey(wallet), String(nowSec()));
  window.dispatchEvent(new Event(SYNC_STATUS_EVENT));
}

/** Deletes the sealed copy on Sirri's server, then stops syncing here. */
export async function deleteSyncedCopy(wallet: string): Promise<boolean> {
  const s = readState(wallet);
  if (s === undefined) return false;
  const r = await call({ action: "delete", token: s.token }, fromB64u(s.key));
  if (r.ok) turnOffHere(wallet);
  return r.ok;
}

/** True when this browser holds synced values that differ from the last sync. */
export function hasLocalChanges(wallet: string): boolean {
  const s = readState(wallet);
  return s !== undefined && !sameSnapshot(s.base, localSnapshot());
}
