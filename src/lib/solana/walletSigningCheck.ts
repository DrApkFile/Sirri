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
 * "payer-first": the wallet pays and signs FIRST on an unsigned transaction; the server checks
 *   the message is the one it built, then the other key (the dealer) signs after. v0 only.
 */
export type TestRole = "payer" | "cosigner" | "payer-cosigned" | "payer-first";
export interface Lifetime {
  readonly blockhash: Blockhash;
  readonly lastValidBlockHeight: bigint;
}

const MEMO_NEVER_SENT = "sirri wallet signing check (never sent)";
const MEMO_SENT_ON_REQUEST = "sirri wallet signing check (sent on request)";

function memo(signers: readonly Address[], text: string): Instruction {
  return {
    programAddress: MEMO_PROGRAM,
    // The memo program checks every listed account signed, so each listed key's signature is required.
    accounts: signers.map((a) => ({ address: a, role: AccountRole.READONLY_SIGNER })),
    data: new TextEncoder().encode(text),
  };
}

/** The transaction to hand to the wallet: unsigned for "payer" and "payer-first", already signed by the other key otherwise. */
export async function buildSigningTest(
  version: TestVersion,
  role: TestRole,
  wallet: Address,
  lifetime: Lifetime,
  otherKeys?: CryptoKeyPair,
): Promise<Transaction> {
  if (role !== "payer" && otherKeys === undefined) throw new Error(`${role} test needs the other signer's keys`);
  if (role === "payer-first" && version !== 0) throw new Error("payer-first is a v0 test");
  const other = role === "payer" ? undefined : await getAddressFromPublicKey(otherKeys!.publicKey);
  const feePayer = role === "cosigner" ? other! : wallet;
  // "payer-cosigned"/"payer-first": the other key signs the memo, so it is a required signer without paying.
  const memoSigners = role === "payer-cosigned" || role === "payer-first" ? [wallet, other!] : [wallet];
  const text = role === "payer-first" ? MEMO_SENT_ON_REQUEST : MEMO_NEVER_SENT;
  const tx =
    version === 1
      ? compileTransaction(
          pipe(
            createTransactionMessage({ version: 1 }),
            (m) => setTransactionMessageFeePayer(feePayer, m),
            (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
            (m) => setTransactionMessageConfig({ computeUnitLimit: SETTLE_CU_LIMIT, loadedAccountsDataSizeLimit: SETTLE_LOADED_DATA_LIMIT }, m),
            (m) => appendTransactionMessageInstruction(memo(memoSigners, text), m),
          ),
        )
      : compileTransaction(
          pipe(
            createTransactionMessage({ version: 0 }),
            (m) => setTransactionMessageFeePayer(feePayer, m),
            (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
            (m) => setTransactionMessageComputeUnitLimit(SETTLE_CU_LIMIT, m),
            (m) => appendTransactionMessageInstruction(memo(memoSigners, text), m),
          ),
        );
  if (role === "payer" || role === "payer-first") return tx as Transaction;
  return (await partiallySignTransaction([otherKeys!], tx as Transaction)) as Transaction;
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

export type CosignOutcome = { readonly ok: true; readonly tx: Transaction } | { readonly ok: false; readonly reason: string };

/**
 * "payer-first", server side: the wallet signed first; the other key signs after, but only
 * the message the server built. The result is the server's own message bytes with the
 * wallet's signature (checked) and the other key's signature; nothing else from the browser.
 */
export async function cosignAfterWallet(built: Transaction, returned: Uint8Array, wallet: Address, otherKeys: CryptoKeyPair): Promise<CosignOutcome> {
  let back: Transaction;
  try {
    back = getTransactionDecoder().decode(returned) as Transaction;
  } catch (e) {
    return { ok: false, reason: `the signed transaction doesn't decode: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!sameBytes(built.messageBytes, back.messageBytes)) return { ok: false, reason: "the wallet changed the message; refusing to co-sign" };
  const sig = back.signatures[wallet];
  if (sig === undefined || sig === null || sig.every((b) => b === 0)) return { ok: false, reason: "the wallet's signature is missing" };
  if (!(await verifySignature(await getPublicKeyFromAddress(wallet), sig, built.messageBytes))) return { ok: false, reason: "the wallet's signature doesn't verify" };
  const withWallet = { ...built, signatures: { ...built.signatures, [wallet]: sig } } as Transaction;
  return { ok: true, tx: (await partiallySignTransaction([otherKeys], withWallet)) as Transaction };
}
