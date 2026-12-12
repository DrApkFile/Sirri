// Joining an open club (D20): the club key reaches the new wallet only inside a box its browser
// alone can open; the server stores that box and can't read it, can't swap in its own box key,
// and can't slip the joiner a key of its own making, because a member on chain signs the box.
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { makeBox, openKey, sealKey } from "@/lib/join/box";
import { checkHandover, checkJoinAsk } from "@/lib/join/check";
import { joinStore } from "@/lib/join/store";
import { handoverMessage, joinMessage, MAX_REQUESTS, sealedHash, sha256Hex } from "@/lib/join/wire";
import { verifyWalletSignature } from "@/lib/community/verify";
import { assertNoClubKey } from "@/lib/club/invite";

function signWith(by: Keypair, text: string): Uint8Array {
  const u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: u(by.secretKey.slice(0, 32)), x: u(by.publicKey.toBytes()) }, format: "jwk" });
  return new Uint8Array(sign(null, new TextEncoder().encode(text), key));
}

const member = Keypair.generate();
const joiner = Keypair.generate();
const outsider = Keypair.generate();
const MEMBER = member.publicKey.toBase58();
const JOINER = joiner.publicKey.toBase58();
const MULTISIG = Keypair.generate().publicKey.toBase58();
const seed = crypto.getRandomValues(new Uint8Array(32));
const invite = { multisig: MULTISIG, seed, name: "Lagos Five", theme: "xstocks-ecosystem" };
const NOW = 1_800_000_000;

async function signedAsk(boxKey: string, by = joiner, issuedAtSec = NOW) {
  const ticketHash = await sha256Hex("ticket");
  const a = { multisig: MULTISIG, wallet: by.publicKey.toBase58(), boxKey, ticketHash, issuedAtSec };
  return { ...a, signature: signWith(by, joinMessage(a)) };
}

async function signedHandover(sealed: Awaited<ReturnType<typeof sealKey>>, by = member) {
  const h = { multisig: MULTISIG, wallet: JOINER, by: by.publicKey.toBase58(), issuedAtSec: NOW };
  return { ...h, sealed, signature: signWith(by, handoverMessage({ ...h, sealedHash: await sealedHash(sealed) })) };
}

describe("joining an open club", () => {
  it("the joiner's browser opens the box and gets the club key, name and theme", async () => {
    const box = await makeBox();
    const sealed = await sealKey(invite, box.publicKey, JOINER);
    const opened = await openKey(sealed, box, MULTISIG, JOINER);
    expect(opened.ok && Array.from(opened.value.seed)).toEqual(Array.from(seed));
    expect(opened.ok && [opened.value.name, opened.value.theme]).toEqual(["Lagos Five", "xstocks-ecosystem"]);
  });

  it("the sealed box holds no club key in any encoding the guard knows", async () => {
    const box = await makeBox();
    const sealed = await sealKey(invite, box.publicKey, JOINER);
    expect(() => assertNoClubKey(JSON.stringify(sealed), seed)).not.toThrow();
  });

  it("another box key, another wallet or a changed byte can't open it", async () => {
    const box = await makeBox();
    const sealed = await sealKey(invite, box.publicKey, JOINER);
    expect((await openKey(sealed, await makeBox(), MULTISIG, JOINER)).ok).toBe(false);
    expect((await openKey(sealed, box, MULTISIG, outsider.publicKey.toBase58())).ok).toBe(false);
    const flipped = sealed.ct.startsWith("A") ? `B${sealed.ct.slice(1)}` : `A${sealed.ct.slice(1)}`;
    expect((await openKey({ ...sealed, ct: flipped }, box, MULTISIG, JOINER)).ok).toBe(false);
  });

  it("a join request needs the joining wallet's signature over its own box key", async () => {
    const box = await makeBox();
    const ask = await signedAsk(box.publicKey);
    const c = { nowSec: NOW, verify: verifyWalletSignature, open: true, members: [MEMBER] };
    expect((await checkJoinAsk(ask, c)).ok).toBe(true);
    const swapped = { ...ask, boxKey: (await makeBox()).publicKey }; // a server swapping in its own box
    expect(await checkJoinAsk(swapped, c)).toMatchObject({ ok: false, code: "JOIN_UNSIGNED" });
  });

  it("refuses closed clubs, stale requests and wallets that are already members", async () => {
    const box = await makeBox();
    const ask = await signedAsk(box.publicKey);
    const c = { nowSec: NOW, verify: verifyWalletSignature, open: true, members: [MEMBER] };
    expect(await checkJoinAsk(ask, { ...c, open: false })).toMatchObject({ ok: false, code: "JOIN_CLOSED" });
    expect(await checkJoinAsk(ask, { ...c, nowSec: NOW + 601 })).toMatchObject({ ok: false, code: "JOIN_STALE" });
    expect(await checkJoinAsk(ask, { ...c, members: [MEMBER, JOINER] })).toMatchObject({ ok: false, code: "JOIN_ALREADY_MEMBER" });
  });

  it("the joiner accepts a box only when a member signed it and the club voted the joiner in", async () => {
    const box = await makeBox();
    const sealed = await sealKey(invite, box.publicKey, JOINER);
    const both = { verify: verifyWalletSignature, members: [MEMBER, JOINER] };
    expect((await checkHandover(await signedHandover(sealed), both)).ok).toBe(true);
    expect(await checkHandover(await signedHandover(sealed), { ...both, members: [MEMBER] })).toMatchObject({ ok: false, code: "JOIN_NOT_MEMBER" });
    expect(await checkHandover(await signedHandover(sealed, outsider), both)).toMatchObject({ ok: false, code: "JOIN_NOT_MEMBER" });
  });

  it("a server can't pass off a box of its own: the member's signature covers the exact box", async () => {
    const box = await makeBox();
    const real = await signedHandover(await sealKey(invite, box.publicKey, JOINER));
    const forged = await sealKey({ ...invite, seed: crypto.getRandomValues(new Uint8Array(32)) }, box.publicKey, JOINER);
    const r = await checkHandover({ ...real, sealed: forged }, { verify: verifyWalletSignature, members: [MEMBER, JOINER] });
    expect(r).toMatchObject({ ok: false, code: "JOIN_UNSIGNED" });
  });

  it("the store caps waiting requests and only answers a request that exists", async () => {
    const club = Keypair.generate().publicKey.toBase58();
    const row = { boxKey: "b", ticketHash: "t", issuedAtSec: NOW, signature: "s", askedAtSec: NOW };
    for (let i = 0; i < MAX_REQUESTS; i++) expect(await joinStore.ask(club, `w${i}`, row)).toBe("saved");
    expect(await joinStore.ask(club, "one-too-many", row)).toBe("full");
    expect(await joinStore.ask(club, "w0", row)).toBe("saved"); // the same wallet asking again replaces its request
    const box = await makeBox();
    const handover = { sealed: await sealKey(invite, box.publicKey, JOINER), by: MEMBER, issuedAtSec: NOW, signature: "s" };
    expect(await joinStore.handOver(club, "nobody", handover)).toBe(false);
    expect(await joinStore.handOver(club, "w1", handover)).toBe(true);
    const stored = JSON.stringify(await joinStore.list(club, NOW));
    expect(() => assertNoClubKey(stored, seed)).not.toThrow();
  });
});
