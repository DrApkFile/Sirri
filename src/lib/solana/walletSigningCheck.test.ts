import { describe, expect, it } from "vitest";
import {
  generateKeyPair,
  getAddressFromPublicKey,
  partiallySignTransaction,
  getTransactionDecoder,
  type Blockhash,
  type Transaction,
} from "@solana/kit";
import { buildSigningTest, encodeWire, inspectSigned } from "./walletSigningCheck";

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
});
