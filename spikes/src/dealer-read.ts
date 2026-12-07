// The dealer's read of an approved, unexecuted club payment (proved in T7, reused by T9).
// The dealer decodes the vault transaction's Rings `transact` instruction, shapes it like the
// SDK's indexed transaction, and decrypts it with its own keys on a throwaway wallet copy.
import { Connection, PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { address, getAddressEncoder, type Address, type Signature, type Transaction } from "@solana/kit";
import { SOL_MINT, Wallet } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { X25519PublicKey } from "@heliuslabs/spr/keypair";
import { decryptTransactions, deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { instructionsOf } from "./common.js";
import { decodeTransact, type DecodedTransact } from "./transact-decode.js";

export const SHIELDED_POOL = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
const PLACEHOLDER_TREE = "11111111111111111111111111111111" as Address; // unknown before execution; storage metadata only

/** Wallet.balance throws TRANSACTION_UNKNOWN_MINT until the wallet has seen that token; that means 0 here. */
export function balanceOf(wallet: Wallet, mint: Address): bigint {
  try { return wallet.balance(mint).amount; }
  catch (e) { if ((e as { code?: string }).code === "TRANSACTION_UNKNOWN_MINT") return 0n; throw e; }
}
export const hex = (b: Uint8Array | undefined) => (b === undefined ? "∅" : Buffer.from(b).toString("hex"));
const addrBytes = (a: string) => Uint8Array.from(getAddressEncoder().encode(address(a)));

/** The decoded instruction, shaped like the SDK's IndexedShieldedTransaction (decrypt side). */
export function previewOf(d: DecodedTransact, ixAccounts: readonly string[], slot: bigint) {
  return {
    slot,
    txSignature: "1111111111111111111111111111111111111111111111111111111111111111" as Signature, // not on chain yet
    txViewingPublicKey: X25519PublicKey.fromBytes(d.txViewingPk),
    salt: d.salt,
    outputSlots: d.outputs.map((o) => ({
      viewTag: o.ownerTag.kind === "inline" ? o.ownerTag.value : addrBytes(ixAccounts[o.ownerTag.index] ?? PLACEHOLDER_TREE),
      outputContext: { hash: o.utxoHash, tree: PLACEHOLDER_TREE, leafIndex: 0n },
      payload: o.data ?? new Uint8Array(0),
    })),
    messages: d.messages,
    nullifiers: d.nullifiers,
    proofless: false,
  };
}
export type Preview = ReturnType<typeof previewOf>;

/** What the dealer's keys see in `preview`, decrypted on a copy (the real wallet is never touched). */
export async function amountSeen(base: Wallet, keys: LocalKeys, preview: Preview, mint: Address = SOL_MINT): Promise<{ seen: bigint; report: unknown }> {
  const copy = deserializeWallet(serializeWallet(base));
  const before = balanceOf(copy, mint);
  const report = await decryptTransactions({ wallet: copy, keys: keys as never, transactions: [preview as never] });
  return { seen: balanceOf(copy, mint) - before, report };
}

export interface PaymentRead { proposalStatus: string; innerPrograms: string[]; seen: bigint; nullifiers: string[]; secondsToExpiry: number; }

/** The dealer's read of proposal `index`: its status, and the SOL its keys see in the one Rings instruction. */
export async function readApprovedPayment(connection: Connection, multisigPda: PublicKey, index: bigint,
  dealerWallet: Wallet, dealerKeys: LocalKeys): Promise<PaymentRead> {
  const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: index });
  const proposal = await multisig.accounts.Proposal.fromAccountAddress(connection, proposalPda);
  const [txPda] = multisig.getTransactionPda({ multisigPda, index });
  const vtx = await multisig.accounts.VaultTransaction.fromAccountAddress(connection, txPda);
  if (vtx.message.addressTableLookups.length > 0) throw new Error("proposal uses address lookup tables; resolve them first");
  const keys = vtx.message.accountKeys.map((k) => k.toBase58());
  const innerPrograms = vtx.message.instructions.map((ix) => keys[ix.programIdIndex]!);
  const ringsIxs = vtx.message.instructions.filter((ix) => keys[ix.programIdIndex] === SHIELDED_POOL);
  if (ringsIxs.length !== 1) throw new Error(`expected exactly 1 Rings instruction, found ${ringsIxs.length}`);
  const ix = ringsIxs[0]!;
  const decoded = decodeTransact(Uint8Array.from(ix.data));
  const preview = previewOf(decoded, Array.from(ix.accountIndexes, (i) => keys[i]!), BigInt(await connection.getSlot("confirmed")));
  const { seen } = await amountSeen(dealerWallet, dealerKeys, preview);
  return { proposalStatus: proposal.status.__kind, innerPrograms, seen, nullifiers: decoded.nullifiers.map(hex),
    secondsToExpiry: Number(decoded.expiryUnixTs) - Math.floor(Date.now() / 1000) };
}

/** Nullifiers (hex) of the one Rings instruction in an SDK-built transaction: the notes it spends. */
export function ringsNullifiers(tx: Transaction): string[] {
  const ixs = instructionsOf(tx).filter((ix) => ix.programId.toBase58() === SHIELDED_POOL);
  if (ixs.length !== 1) throw new Error(`expected exactly 1 Rings instruction, found ${ixs.length}`);
  return decodeTransact(Uint8Array.from(ixs[0]!.data)).nullifiers.map(hex);
}
