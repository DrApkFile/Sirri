// Dev check for atomic settlement (T9): can a member's browser wallet sign a version 1
// transaction, and does it leave the message alone when someone else already signed it?
// Builds harmless memo transactions (never sent) in the two shapes settlement could use:
// v1 with the compute limit in the message config (option a), and v0 with a ComputeBudget
// instruction (option b). Pure: no network, no wallet; the page supplies both.
import {
  address,
  pipe,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageConfig,
  setTransactionMessageComputeUnitLimit,
  appendTransactionMessageInstruction,
  compileTransaction,
  partiallySignTransaction,
  getTransactionEncoder,
  getTransactionDecoder,
  getPublicKeyFromAddress,
  getAddressFromPublicKey,
  verifySignature,
  AccountRole,
  type Address,
  type Blockhash,
  type Instruction,
  type Transaction,
} from "@solana/kit";

export const MEMO_PROGRAM = address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** What T9's combined transaction asked for (the most a transaction may ask for). */
export const SETTLE_CU_LIMIT = 1_400_000;
/** What the Rings SDK sets on its own v1 transactions. */
export const SETTLE_LOADED_DATA_LIMIT = 64 * 1024 * 1024;

export type TestVersion = 0 | 1;
/**
 * "payer": the wallet pays the fee and signs alone.
 * "cosigner": like T9's settlement, another key (the dealer) pays and signs first.
 * "payer-cosigned": like T9b's settlement, the wallet pays but another key has already signed.
 */
export type TestRole = "payer" | "cosigner" | "payer-cosigned";
export interface Lifetime {
  readonly blockhash: Blockhash;
  readonly lastValidBlockHeight: bigint;
}

function memo(signers: readonly Address[]): Instruction {
  return {
    programAddress: MEMO_PROGRAM,
    // The memo program checks every listed account signed, so each listed key's signature is required.
    accounts: signers.map((a) => ({ address: a, role: AccountRole.READONLY_SIGNER })),
    data: new TextEncoder().encode("sirri wallet signing check (never sent)"),
  };
}

/** The transaction to hand to the wallet: unsigned for "payer", already signed by the other key otherwise. */
export async function buildSigningTest(
  version: TestVersion,
  role: TestRole,
  wallet: Address,
  lifetime: Lifetime,
  otherKeys?: CryptoKeyPair,
): Promise<Transaction> {
  if (role !== "payer" && otherKeys === undefined) throw new Error(`${role} test needs the other signer's keys`);
  const other = role === "payer" ? undefined : await getAddressFromPublicKey(otherKeys!.publicKey);
  const feePayer = role === "cosigner" ? other! : wallet;
  // "payer-cosigned": the other key signs the memo, so it is a required signer without paying.
  const memoSigners = role === "payer-cosigned" ? [wallet, other!] : [wallet];
  const tx =
    version === 1
      ? compileTransaction(
          pipe(
            createTransactionMessage({ version: 1 }),
            (m) => setTransactionMessageFeePayer(feePayer, m),
            (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
            (m) => setTransactionMessageConfig({ computeUnitLimit: SETTLE_CU_LIMIT, loadedAccountsDataSizeLimit: SETTLE_LOADED_DATA_LIMIT }, m),
            (m) => appendTransactionMessageInstruction(memo(memoSigners), m),
          ),
        )
      : compileTransaction(
          pipe(
            createTransactionMessage({ version: 0 }),
            (m) => setTransactionMessageFeePayer(feePayer, m),
            (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
            (m) => setTransactionMessageComputeUnitLimit(SETTLE_CU_LIMIT, m),
            (m) => appendTransactionMessageInstruction(memo(memoSigners), m),
          ),
        );
  return role === "payer" ? (tx as Transaction) : ((await partiallySignTransaction([otherKeys!], tx as Transaction)) as Transaction);
}

export function encodeWire(tx: Transaction): Uint8Array {
  return Uint8Array.from(getTransactionEncoder().encode(tx));
}

export interface SigningReport {
  /** The returned transaction could be decoded at all. */
  readonly decoded: boolean;
  /** Message version the wallet handed back ("legacy" if the top bit was clear). */
  readonly returnedVersion: number | "legacy" | null;
  /** Byte-for-byte the message we asked it to sign (a wallet that adds instructions breaks a co-signed transaction). */
  readonly messageUnchanged: boolean;
  /** The wallet's signature slot is filled. */
  readonly walletSigned: boolean;
  /** The wallet's signature verifies over the returned message; null if this browser has no Ed25519 in WebCrypto. */
  readonly walletSignatureValid: boolean | null;
  /** For "cosigner" and "payer-cosigned": every signature that was there before is still there, unchanged. */
  readonly earlierSignaturesKept: boolean;
  /** Everything settlement needs: decoded, same message, signed, valid (or unknowable), earlier signatures kept. */
  readonly ok: boolean;
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** What the wallet did to the transaction it was given. */
export async function inspectSigned(sent: Transaction, returned: Uint8Array, wallet: Address): Promise<SigningReport> {
  let back: Transaction;
  try {
    back = getTransactionDecoder().decode(returned) as Transaction;
  } catch (e) {
    // Not decodable as a Solana transaction: report it rather than throw, the page shows the raw error elsewhere.
    void e;
    return { decoded: false, returnedVersion: null, messageUnchanged: false, walletSigned: false, walletSignatureValid: null, earlierSignaturesKept: false, ok: false };
  }
  const first = back.messageBytes[0];
  const returnedVersion = first === undefined ? null : first & 0x80 ? first & 0x7f : "legacy";
  const messageUnchanged = sameBytes(sent.messageBytes, back.messageBytes);
  const sig = back.signatures[wallet];
  const walletSigned = sig !== undefined && sig !== null && sig.some((b) => b !== 0);
  let walletSignatureValid: boolean | null = false;
  if (walletSigned) {
    try {
      walletSignatureValid = await verifySignature(await getPublicKeyFromAddress(wallet), sig, back.messageBytes);
    } catch (e) {
      // Older browsers lack Ed25519 in WebCrypto; the devnet simulation on the page is the fallback check.
      void e;
      walletSignatureValid = null;
    }
  }
  const earlierSignaturesKept = Object.entries(sent.signatures).every(([who, s]) => {
    if (s === null || who === wallet) return true;
    const now = back.signatures[who as Address];
    return now !== undefined && now !== null && sameBytes(s, now);
  });
  const ok = messageUnchanged && walletSigned && walletSignatureValid !== false && earlierSignaturesKept;
  return { decoded: true, returnedVersion, messageUnchanged, walletSigned, walletSignatureValid, earlierSignaturesKept, ok };
}
