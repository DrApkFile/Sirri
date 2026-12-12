// Club-key backup (D18): the server only ever holds ciphertext; only the same wallet's signature
// opens it; only the wallet itself can save, read or delete it, and a save covers the exact blob.
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { backupKey, b64u, openBackup, sealBackup, unlockMessage } from "@/lib/club/backup";
import { blobHash, requestMessage } from "@/lib/club/backupWire";
import { checkBackupRequest } from "@/lib/backup/check";
import { verifyWalletSignature } from "@/lib/community/verify";
import type { StoredClub } from "@/lib/club/store";

function signWith(by: Keypair, text: string): Uint8Array {
  const u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: u(by.secretKey.slice(0, 32)), x: u(by.publicKey.toBytes()) }, format: "jwk" });
  return new Uint8Array(sign(null, new TextEncoder().encode(text), key));
}

const me = Keypair.generate();
const other = Keypair.generate();
const ME = me.publicKey.toBase58();
const seed = crypto.getRandomValues(new Uint8Array(32));
const club: StoredClub = {
  multisig: Keypair.generate().publicKey.toBase58(),
  vault: Keypair.generate().publicKey.toBase58(),
  seedB64u: b64u(seed),
  name: "Lagos Five",
  theme: "xstocks-ecosystem",
  inviteUrl: `https://sirri.example/join/x#${b64u(seed)}`,
};
const NOW = 1_800_000_000;
const checks = { nowSec: NOW, verify: verifyWalletSignature };

describe("club-key backup", () => {
  it("the same wallet signing again gets the same key and opens the backup", async () => {
    const sealed = await sealBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, [club]);
    expect(await openBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, sealed)).toEqual([club]);
  });
  it("the ciphertext holds neither the club key nor the club's address", async () => {
    const sealed = await sealBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, [club]);
    const text = JSON.stringify(sealed);
    expect(text).not.toContain(club.seedB64u);
    expect(text).not.toContain(club.multisig);
    expect(text).not.toContain(Buffer.from(seed).toString("base64"));
  });
  it("another wallet's signature can't open it, and a changed blob doesn't open", async () => {
    const sealed = await sealBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, [club]);
    expect(await openBackup(await backupKey(signWith(other, unlockMessage(ME)), ME), ME, sealed)).toBeUndefined();
    const flipped = { ...sealed, ct: (sealed.ct[0] === "A" ? "B" : "A") + sealed.ct.slice(1) };
    expect(await openBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, flipped)).toBeUndefined();
  });
  it("a blob sealed for one wallet doesn't open under another wallet's name (bound to the address)", async () => {
    const sig = signWith(me, unlockMessage(ME));
    const sealed = await sealBackup(await backupKey(sig, ME), ME, [club]);
    const OTHER = other.publicKey.toBase58();
    expect(await openBackup(await backupKey(sig, OTHER), OTHER, sealed)).toBeUndefined();
  });
});

describe("backup requests", () => {
  async function put(by: Keypair, wallet: string, at = NOW) {
    const backup = await sealBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, [club]);
    const signature = signWith(by, requestMessage({ action: "put", wallet, issuedAtSec: at, blobHash: await blobHash(backup) }));
    return { action: "put" as const, wallet, issuedAtSec: at, signature, backup };
  }
  it("the wallet itself can save, read and delete", async () => {
    expect((await checkBackupRequest(await put(me, ME), checks)).ok).toBe(true);
    for (const action of ["get", "delete"] as const) {
      const signature = signWith(me, requestMessage({ action, wallet: ME, issuedAtSec: NOW }));
      expect((await checkBackupRequest({ action, wallet: ME, issuedAtSec: NOW, signature }, checks)).ok).toBe(true);
    }
  });
  it("refuses another wallet, a swapped blob, an old signature and a read signature used to delete", async () => {
    expect(await checkBackupRequest(await put(other, ME), checks)).toMatchObject({ ok: false, code: "BACKUP_UNSIGNED" });
    const good = await put(me, ME);
    const swapped = await sealBackup(await backupKey(signWith(me, unlockMessage(ME)), ME), ME, []);
    expect(await checkBackupRequest({ ...good, backup: swapped }, checks)).toMatchObject({ ok: false, code: "BACKUP_UNSIGNED" });
    expect(await checkBackupRequest(await put(me, ME, NOW - 601), checks)).toMatchObject({ ok: false, code: "BACKUP_STALE" });
    const read = signWith(me, requestMessage({ action: "get", wallet: ME, issuedAtSec: NOW }));
    expect(await checkBackupRequest({ action: "delete", wallet: ME, issuedAtSec: NOW, signature: read }, checks)).toMatchObject({ ok: false, code: "BACKUP_UNSIGNED" });
  });
  it("the unlock text is never a valid request signature", async () => {
    const unlock = signWith(me, unlockMessage(ME));
    expect(await checkBackupRequest({ action: "get", wallet: ME, issuedAtSec: NOW, signature: unlock }, checks)).toMatchObject({ ok: false, code: "BACKUP_UNSIGNED" });
  });
});
