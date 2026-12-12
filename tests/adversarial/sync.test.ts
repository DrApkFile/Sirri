// Automatic sync (D21): the server only ever holds ciphertext; only the same wallet's signature
// opens it; a sync pass is the wallet's own and can't be forged or stretched; two devices' changes
// combine without losing a club; a stale save is refused instead of overwriting another device.
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { b64u, openVault, sealVault, unlockMessage, vaultKey, vaultKeyBytes } from "@/lib/sync/vault";
import { checkSyncOpen, issueSyncToken, readSyncToken, syncKey } from "@/lib/sync/session";
import { isSynced, merge3 } from "@/lib/sync/merge";
import { syncStore } from "@/lib/sync/store";
import { syncOpenMessage } from "@/lib/sync/wire";
import { verifyWalletSignature } from "@/lib/community/verify";
import { assertNoClubKey } from "@/lib/club/invite";

function signWith(by: Keypair, text: string): Uint8Array {
  const u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: u(by.secretKey.slice(0, 32)), x: u(by.publicKey.toBytes()) }, format: "jwk" });
  return new Uint8Array(sign(null, new TextEncoder().encode(text), key));
}

const me = Keypair.generate();
const other = Keypair.generate();
const ME = me.publicKey.toBase58();
const OTHER = other.publicKey.toBase58();
const seed = crypto.getRandomValues(new Uint8Array(32));
const MULTISIG = Keypair.generate().publicKey.toBase58();
const club = { multisig: MULTISIG, vault: Keypair.generate().publicKey.toBase58(), seedB64u: b64u(seed), name: "Lagos Five", theme: "xstocks-ecosystem", inviteUrl: "https://sirri.example/join/x" };
const data = { "sirri.clubs.v1": JSON.stringify([club]), "sirri.currency": "NGN" };
const NOW = 1_800_000_000;
const keyFor = async (by: Keypair) => vaultKey(await vaultKeyBytes(signWith(by, unlockMessage(by.publicKey.toBase58())), by.publicKey.toBase58()));
const secret = "11".repeat(32);

describe("sync: sealing", () => {
  it("the same wallet signing again on another device opens what it sealed", async () => {
    const sealed = await sealVault(await keyFor(me), ME, data);
    expect(await openVault(await keyFor(me), ME, sealed)).toEqual(data);
  });
  it("the ciphertext holds neither the club key nor the club's address", async () => {
    const text = JSON.stringify(await sealVault(await keyFor(me), ME, data));
    expect(() => assertNoClubKey(text, seed)).not.toThrow();
    expect(text).not.toContain(MULTISIG);
  });
  it("another wallet, or one changed character, can't open it", async () => {
    const sealed = await sealVault(await keyFor(me), ME, data);
    expect(await openVault(await keyFor(other), OTHER, sealed)).toBeUndefined();
    expect(await openVault(await keyFor(me), OTHER, sealed)).toBeUndefined();
    const flipped = sealed.ct.startsWith("A") ? `B${sealed.ct.slice(1)}` : `A${sealed.ct.slice(1)}`;
    expect(await openVault(await keyFor(me), ME, { ...sealed, ct: flipped })).toBeUndefined();
  });
  it("a backup made with the old Back up button opens as its clubs", async () => {
    const key = await keyFor(me);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify({ v: 1, clubs: [club] }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`sirri-club-backup-v1|${ME}`) }, key, plain));
    expect(await openVault(key, ME, { v: 1, iv: b64u(iv), ct: b64u(ct) })).toEqual({ "sirri.clubs.v1": JSON.stringify([club]) });
  });
});

describe("sync: the pass", () => {
  it("is issued only for a fresh signature by the wallet it names", async () => {
    const c = { nowSec: NOW, verify: verifyWalletSignature };
    const sig = signWith(me, syncOpenMessage(ME, NOW));
    expect((await checkSyncOpen({ wallet: ME, issuedAtSec: NOW, signature: sig }, c)).ok).toBe(true);
    expect(await checkSyncOpen({ wallet: OTHER, issuedAtSec: NOW, signature: sig }, c)).toMatchObject({ ok: false, code: "SYNC_UNSIGNED" });
    expect(await checkSyncOpen({ wallet: ME, issuedAtSec: NOW, signature: sig }, { ...c, nowSec: NOW + 601 })).toMatchObject({ ok: false, code: "SYNC_STALE" });
    expect(await checkSyncOpen({ wallet: ME, issuedAtSec: NOW, signature: signWith(me, unlockMessage(ME)) }, c)).toMatchObject({ ok: false, code: "SYNC_UNSIGNED" });
  });
  it("names its wallet, can't be edited or reused by another server, and ends", () => {
    const key = syncKey(secret);
    const { token, expiresAtSec } = issueSyncToken(key, ME, NOW);
    expect(readSyncToken(key, token, NOW)).toMatchObject({ ok: true, value: { wallet: ME } });
    const [payload, tag] = token.split(".");
    const forged = `${Buffer.from(`sync.${OTHER}.${expiresAtSec}`).toString("base64url")}.${tag}`;
    expect(readSyncToken(key, forged, NOW)).toMatchObject({ ok: false, code: "SYNC_SESSION_INVALID" });
    expect(readSyncToken(syncKey("22".repeat(32)), `${payload}.${tag}`, NOW)).toMatchObject({ ok: false, code: "SYNC_SESSION_INVALID" });
    expect(readSyncToken(key, token, expiresAtSec)).toMatchObject({ ok: false, code: "SYNC_SESSION_EXPIRED" });
  });
});

describe("sync: two devices", () => {
  const c = (multisig: string) => ({ ...club, multisig });
  const list = (...ids: string[]) => JSON.stringify(ids.map(c));
  it("a club joined on each device ends up on both", () => {
    const base = { "sirri.clubs.v1": list("A") };
    const merged = merge3(base, { "sirri.clubs.v1": list("A", "B") }, { "sirri.clubs.v1": list("A", "C") });
    expect((JSON.parse(merged["sirri.clubs.v1"]!) as { multisig: string }[]).map((x) => x.multisig).sort()).toEqual(["A", "B", "C"]);
  });
  it("first sync on a new device keeps both devices' clubs", () => {
    const merged = merge3({}, { "sirri.clubs.v1": list("B") }, { "sirri.clubs.v1": list("A") });
    expect((JSON.parse(merged["sirri.clubs.v1"]!) as { multisig: string }[]).map((x) => x.multisig).sort()).toEqual(["A", "B"]);
  });
  it("a change or removal on one device wins over an untouched value on the other", () => {
    const base = { "sirri.currency": "USD", "sirri.join.X.Y": "box" };
    expect(merge3(base, { "sirri.currency": "NGN", "sirri.join.X.Y": "box" }, base)).toEqual({ "sirri.currency": "NGN", "sirri.join.X.Y": "box" });
    expect(merge3(base, { "sirri.currency": "USD" }, base)).toEqual({ "sirri.currency": "USD" });
    expect(merge3(base, base, { "sirri.currency": "EUR" })).toEqual({ "sirri.currency": "EUR" });
  });
  it("unread markers keep the furthest read and seen votes add up", () => {
    const m = merge3({ "sirri:chat-seen:X": "3", "sirri:seen-votes": "[]" }, { "sirri:chat-seen:X": "9", "sirri:seen-votes": '["a"]' }, { "sirri:chat-seen:X": "5", "sirri:seen-votes": '["b"]' });
    expect(m["sirri:chat-seen:X"]).toBe("9");
    expect((JSON.parse(m["sirri:seen-votes"]!) as string[]).sort()).toEqual(["a", "b"]);
  });
  it("sync's own state and rebuilt caches never leave the device", () => {
    expect(isSynced("sirri.sync.abc")).toBe(false);
    expect(isSynced("sirri.sync.off.abc")).toBe(false);
    expect(isSynced("sirri:names:abc")).toBe(false);
    expect(isSynced("sirri.clubs.v1")).toBe(true);
    expect(merge3({}, { "sirri.sync.abc": "secret" }, {})).toEqual({});
  });
  it("a save based on an old version is refused, not written over another device's", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const sealed = await sealVault(await keyFor(me), ME, data);
    expect(await syncStore.put(wallet, sealed, 0, NOW)).toEqual({ ok: true, version: 1 });
    expect(await syncStore.put(wallet, sealed, 0, NOW)).toEqual({ ok: false, version: 1 });
    expect(await syncStore.put(wallet, sealed, 1, NOW)).toEqual({ ok: true, version: 2 });
  });
});
