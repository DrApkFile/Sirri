// What the dealer signs for an atomic buy (D7, option c), composed from parts it built
// itself. Pure: no network. Shape proven by spike T9b: version 0, the member pays the fee,
// a compute limit, the club's Squads execute (the member executes), then the dealer's Rings
// delivery exactly as the SDK built it, compressed with the club's lookup table.
import {
  ComputeBudgetProgram,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
  type TransactionInstruction,
} from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { accept, refuse, type Result } from "@/core/errors";

/** As T9b (308,325 CU used). */
export const SETTLE_COMPUTE_UNITS = 1_400_000;
export const V0_SIZE_LIMIT = 1_232;

/** The two accounts that change with every buy: never in the club's table. */
export function perBuyAccounts(multisigPda: PublicKey, transactionIndex: bigint): string[] {
  const [proposal] = multisig.getProposalPda({ multisigPda, transactionIndex });
  const [transaction] = multisig.getTransactionPda({ multisigPda, index: transactionIndex });
  return [proposal.toBase58(), transaction.toBase58()];
}

/**
 * The club's table: every account the settlement names that is the same for every buy of
 * this club. Not signers, not the programs it calls, not the per-buy PDAs, and never a mint
 * or anything else in `never` (the table is public and long-lived). Sorted, so the same club
 * always asks for the same table.
 */
export function tableContents(instructions: readonly TransactionInstruction[], never: readonly string[]): string[] {
  const programs = new Set(instructions.map((ix) => ix.programId.toBase58()));
  const signers = new Set(instructions.flatMap((ix) => ix.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())));
  const excluded = new Set(never);
  const keys = instructions.flatMap((ix) => ix.keys.map((k) => k.pubkey.toBase58()));
  return [...new Set(keys)].filter((k) => !programs.has(k) && !signers.has(k) && !excluded.has(k)).sort();
}

/**
 * Accounts the settlement creates (Rings writes a new record account for each private leg,
 * a different address every time). They don't exist before the buy, so a table listing them
 * would only fit that one buy. `infos` is the chain's answer for `addresses`, in order.
 */
export function notYetCreated(addresses: readonly string[], infos: readonly (unknown | null)[]): string[] {
  if (infos.length !== addresses.length) throw new Error("account read doesn't match the addresses asked for");
  return addresses.filter((_, i) => infos[i] === null);
}

export interface SettlementParts {
  readonly member: PublicKey;
  readonly blockhash: string;
  readonly execute: TransactionInstruction;
  readonly delivery: readonly TransactionInstruction[];
  readonly table: AddressLookupTableAccount;
}

/** The unsigned settlement. Refuses if it doesn't fit one v0 transaction. */
export function composeSettlement(p: SettlementParts): Result<VersionedTransaction> {
  const tooBig = refuse("SETTLEMENT_WOULD_FAIL", `the settlement doesn't fit one transaction (${V0_SIZE_LIMIT} bytes)`);
  let tx: VersionedTransaction;
  try {
    const message = new TransactionMessage({
      payerKey: p.member,
      recentBlockhash: p.blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: SETTLE_COMPUTE_UNITS }), p.execute, ...p.delivery],
    }).compileToV0Message([p.table]);
    tx = new VersionedTransaction(message);
    if (tx.serialize().length > V0_SIZE_LIMIT) return tooBig;
  } catch (e) {
    if (e instanceof RangeError) return tooBig; // web3.js encodes into a 1,232-byte buffer and throws past it
    throw e;
  }
  return accept(tx);
}
