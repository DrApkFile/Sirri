import { describe, expect, it } from "vitest";
import {
  generateKeyPair,
  getPublicKeyFromAddress,
  verifySignature,
  getAddressFromPublicKey,
  partiallySignTransaction,
  getTransactionDecoder,
  type Blockhash,
  type Transaction,
} from "@solana/kit";
import { VersionedTransaction } from "@solana/web3.js";
import { buildSigningTest, cosignAfterWallet, encodeWire, inspectSigned } from "./walletSigningCheck";

const lifetime = { blockhash: "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi" as Blockhash, lastValidBlockHeight: 1_000n };

/** Stand-in for a well-behaved wallet: decode the wire bytes, add its signature, re-encode. */
async function honestWallet(keys: CryptoKeyPair, wire: Uint8Array): Promise<Uint8Array> {
  const tx = getTransactionDecoder().decode(wire) as Transaction;
  return encodeWire((await partiallySignTransaction([keys], tx)) as Transaction);
}

describe("wallet signing check", () => {
  for (const version of [0, 1] as const) {
    it(`v${version}: a wallet that signs and changes nothing passes, as payer, as co-signer, and as payer after another signer`, async () => {
      const walletKeys = await generateKeyPair();
      const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
      const dealerKeys = await generateKeyPair();
      for (const role of ["payer", "cosigner", "payer-cosigned"] as const) {
        const sent = await buildSigningTest(version, role, wallet, lifetime, dealerKeys);
        expect(sent.messageBytes[0]! & 0x7f).toBe(version);
        const report = await inspectSigned(sent, await honestWallet(walletKeys, encodeWire(sent)), wallet);
        expect(report).toMatchObject({ decoded: true, returnedVersion: version, messageUnchanged: true, walletSigned: true, walletSignatureValid: true, earlierSignaturesKept: true, ok: true });
      }
    });
  }

  it("payer-cosigned: the wallet pays, the other key has signed and is a required signer", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const dealerKeys = await generateKeyPair();
    const dealer = await getAddressFromPublicKey(dealerKeys.publicKey);
    const sent = await buildSigningTest(0, "payer-cosigned", wallet, lifetime, dealerKeys);
    const signers = Object.keys(sent.signatures);
    expect(signers[0]).toBe(wallet); // fee payer comes first
    expect(signers).toContain(dealer);
    expect(sent.signatures[wallet]).toBeNull();
    expect(sent.signatures[dealer]).not.toBeNull();
  });

  it("fails a wallet that returns the transaction unsigned", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const sent = await buildSigningTest(1, "payer", wallet, lifetime);
    const report = await inspectSigned(sent, encodeWire(sent), wallet);
    expect(report.walletSigned).toBe(false);
    expect(report.ok).toBe(false);
  });

  it("fails a wallet that rewrites the message (it would void the dealer's signature)", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const dealerKeys = await generateKeyPair();
    const sent = await buildSigningTest(1, "cosigner", wallet, lifetime, dealerKeys);
    // A wallet that re-builds the transaction on a fresh blockhash and signs that instead.
    const other = await buildSigningTest(1, "cosigner", wallet, { ...lifetime, blockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi" as Blockhash }, dealerKeys);
    const report = await inspectSigned(sent, await honestWallet(walletKeys, encodeWire(other)), wallet);
    expect(report.messageUnchanged).toBe(false);
    expect(report.ok).toBe(false);
  });

  it("fails a wallet that drops the fee payer's earlier signature", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const dealerKeys = await generateKeyPair();
    const sent = await buildSigningTest(1, "cosigner", wallet, lifetime, dealerKeys);
    const dealer = await getAddressFromPublicKey(dealerKeys.publicKey);
    const stripped = { ...sent, signatures: { ...sent.signatures, [dealer]: null } } as Transaction;
    const report = await inspectSigned(sent, await honestWallet(walletKeys, encodeWire(stripped)), wallet);
    expect(report.earlierSignaturesKept).toBe(false);
    expect(report.ok).toBe(false);
  });

  it("reports bytes that are not a transaction as undecoded, without throwing", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const sent = await buildSigningTest(1, "payer", wallet, lifetime);
    expect((await inspectSigned(sent, new Uint8Array([1, 2, 3]), wallet)).decoded).toBe(false);
  });

  for (const role of ["payer", "cosigner", "payer-cosigned", "payer-first"] as const) {
    it(`v0 ${role}: the adapter's class (web3.js VersionedTransaction) round-trips the server's bytes unchanged`, async () => {
      const walletKeys = await generateKeyPair();
      const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
      const wire = encodeWire(await buildSigningTest(0, role, wallet, lifetime, await generateKeyPair()));
      // What the page does before the adapter's signTransaction, and what the adapter then serializes for the wallet.
      expect(Array.from(VersionedTransaction.deserialize(wire).serialize())).toEqual(Array.from(wire));
    });
  }

  it("v1 can't take the adapter path: web3.js 1.99 reads a v1 message but refuses to serialize it", async () => {
    const walletKeys = await generateKeyPair();
    const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
    const wire = encodeWire(await buildSigningTest(1, "payer", wallet, lifetime));
    const vtx = VersionedTransaction.deserialize(wire);
    expect(vtx.version).toBe(1);
    expect(() => vtx.serialize()).toThrow(/version 1 .*not supported/);
  });

  describe("payer-first (wallet signs first, server co-signs after)", () => {
    async function setup() {
      const walletKeys = await generateKeyPair();
      const wallet = await getAddressFromPublicKey(walletKeys.publicKey);
      const dealerKeys = await generateKeyPair();
      const dealer = await getAddressFromPublicKey(dealerKeys.publicKey);
      const built = await buildSigningTest(0, "payer-first", wallet, lifetime, dealerKeys);
      return { walletKeys, wallet, dealerKeys, dealer, built };
    }

    it("is v0, unsigned, wallet as fee payer, dealer a required signer", async () => {
      const { wallet, dealer, built } = await setup();
      expect(built.messageBytes[0]! & 0x7f).toBe(0);
      expect(Object.keys(built.signatures)[0]).toBe(wallet);
      expect(built.signatures[wallet]).toBeNull();
      expect(built.signatures[dealer]).toBeNull();
    });

    it("refuses a v1 build", async () => {
      const { wallet, dealerKeys } = await setup();
      await expect(buildSigningTest(1, "payer-first", wallet, lifetime, dealerKeys)).rejects.toThrow(/v0/);
    });

    it("co-signs an honest wallet's signature: both signatures verify over the server's message", async () => {
      const { walletKeys, wallet, dealerKeys, dealer, built } = await setup();
      const out = await cosignAfterWallet(built, await honestWallet(walletKeys, encodeWire(built)), wallet, dealerKeys);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(Array.from(out.tx.messageBytes)).toEqual(Array.from(built.messageBytes));
      for (const who of [wallet, dealer]) {
        expect(await verifySignature(await getPublicKeyFromAddress(who), out.tx.signatures[who]!, out.tx.messageBytes)).toBe(true);
      }
    });

    it("refuses when the wallet changed the message", async () => {
      const { walletKeys, wallet, dealerKeys, built } = await setup();
      const other = await buildSigningTest(0, "payer-first", wallet, { ...lifetime, blockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi" as Blockhash }, dealerKeys);
      const out = await cosignAfterWallet(built, await honestWallet(walletKeys, encodeWire(other)), wallet, dealerKeys);
      expect(out).toMatchObject({ ok: false, reason: expect.stringMatching(/changed the message/) });
    });

    it("refuses an unsigned return", async () => {
      const { wallet, dealerKeys, built } = await setup();
      expect(await cosignAfterWallet(built, encodeWire(built), wallet, dealerKeys)).toMatchObject({ ok: false, reason: expect.stringMatching(/missing/) });
    });

    it("refuses a signature by some other key in the wallet's slot", async () => {
      const { wallet, dealerKeys, built } = await setup();
      const impostor = await generateKeyPair();
      // Forge the wallet's slot by hand: a valid Ed25519 signature, but by the wrong key.
      const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", impostor.privateKey, Uint8Array.from(built.messageBytes)));
      const bad = encodeWire({ ...built, signatures: { ...built.signatures, [wallet]: sig } } as Transaction);
      expect(await cosignAfterWallet(built, bad, wallet, dealerKeys)).toMatchObject({ ok: false, reason: expect.stringMatching(/doesn't verify/) });
    });

    it("refuses bytes that aren't a transaction", async () => {
      const { wallet, dealerKeys, built } = await setup();
      expect((await cosignAfterWallet(built, new Uint8Array([1, 2, 3]), wallet, dealerKeys)).ok).toBe(false);
    });
  });
});
