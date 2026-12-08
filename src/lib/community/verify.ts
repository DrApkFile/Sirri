// Ed25519 check of a wallet's signMessage signature over the exact bytes (Gloam's verifier,
// WebCrypto). A malformed address is just "not signed".
export async function verifyWalletSignature(member: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
  const gloam = await import("@gloamtrade/sdk/solana");
  let key: Uint8Array;
  try {
    key = gloam.base58Decode(member);
  } catch {
    return false; // not base58: no wallet could have signed
  }
  return gloam.isPlainSolanaSignature(key, message, signature);
}
