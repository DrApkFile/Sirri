// What the member's browser accepts from the dealer before the wallet sees it (A11). The
// member trusts the dealer no more than the dealer trusts the club: the transaction must be
// exactly "this proposal's execute plus a Rings delivery, with me paying only the fee".
// Pure apart from WebCrypto signature checking. Works in the browser and in Node.
import { PublicKey, type AddressLookupTableAccount, type VersionedTransaction } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { address, getPublicKeyFromAddress, verifySignature, type SignatureBytes } from "@solana/kit";
import { accept, refuse, type Result } from "@/core/errors";
import { COMPUTE_BUDGET, RINGS_SHIELDED_POOL } from "@/lib/squads/inspect";
import { SETTLE_COMPUTE_UNITS } from "./settle";

const SET_COMPUTE_UNIT_LIMIT = 2;
const EXECUTE_DISCRIMINATOR: readonly number[] = multisig.generated.vaultTransactionExecuteInstructionDiscriminator;

export interface SettlementExpectation {
  readonly member: string;
  readonly dealer: string;
  readonly multisig: string;
  readonly transactionIndex: bigint;
  readonly neverInTable: readonly string[]; // every mint the app knows
}

/** The Rings delivery, with its accounts resolved, for the club-side amount check. */
export interface CheckedSettlement {
  readonly delivery: { readonly data: Uint8Array; readonly accounts: readonly string[] };
}

const mismatch = (detail: string) => refuse("SETTLEMENT_TX_MISMATCH", detail);

function startsWith(data: Uint8Array, prefix: readonly number[]): boolean {
  return prefix.every((b, i) => data[i] === b);
}

async function dealerSignatureValid(tx: VersionedTransaction, dealer: string, index: number): Promise<boolean> {
  const sig = tx.signatures[index];
  if (sig === undefined || sig.every((b) => b === 0)) return false;
  const key = await getPublicKeyFromAddress(address(dealer));
  return verifySignature(key, sig as SignatureBytes, tx.message.serialize());
}

export async function checkSettlementTransaction(
  tx: VersionedTransaction,
  tables: readonly AddressLookupTableAccount[],
  want: SettlementExpectation,
): Promise<Result<CheckedSettlement>> {
  if (tx.version !== 0) return mismatch(`version ${String(tx.version)}, expected 0`);
  const msg = tx.message;
  const signers = msg.staticAccountKeys.slice(0, msg.header.numRequiredSignatures).map((k) => k.toBase58());
  if (signers.length !== 2 || signers[0] !== want.member || signers[1] !== want.dealer) {
    return mismatch(`signers are ${signers.join(", ")}; expected you (paying the fee) and the dealer`);
  }
  if (tx.signatures[0]?.some((b) => b !== 0) === true) return mismatch("your signature slot is already filled");
  if (!(await dealerSignatureValid(tx, want.dealer, 1))) return mismatch("the dealer's signature doesn't verify");

  const neverInTable = new Set(want.neverInTable);
  for (const lookup of msg.addressTableLookups) {
    const table = tables.find((t) => t.key.equals(lookup.accountKey));
    if (table === undefined) return mismatch(`lookup table ${lookup.accountKey.toBase58()} wasn't provided`);
    const banned = table.state.addresses.find((a) => neverInTable.has(a.toBase58()));
    if (banned !== undefined) return mismatch(`the lookup table names ${banned.toBase58()}, which must never be in it`);
  }
  let keys: string[];
  try {
    const resolved = msg.getAccountKeys({ addressLookupTableAccounts: [...tables] });
    const looked = resolved.accountKeysFromLookups ?? { writable: [], readonly: [] };
    keys = [...resolved.staticAccountKeys, ...looked.writable, ...looked.readonly].map((k) => k.toBase58());
  } catch (e) {
    return mismatch(`couldn't resolve the lookup table: ${e instanceof Error ? e.message : String(e)}`);
  }

  const ixs = msg.compiledInstructions.map((ix) => ({ program: keys[ix.programIdIndex], accounts: ix.accountKeyIndexes.map((i) => keys[i]), data: ix.data }));
  if (ixs.some((ix) => ix.program === undefined || ix.accounts.some((a) => a === undefined))) return mismatch("an instruction names an account outside the message");
  const [budget, execute, ...rest] = ixs;
  if (budget === undefined || budget.program !== COMPUTE_BUDGET || budget.accounts.length !== 0 || budget.data.length !== 5 || budget.data[0] !== SET_COMPUTE_UNIT_LIMIT) {
    return mismatch("the first instruction must be a compute limit (and nothing that sets a price)");
  }
  const units = new DataView(budget.data.buffer, budget.data.byteOffset).getUint32(1, true);
  if (units > SETTLE_COMPUTE_UNITS) return mismatch(`compute limit ${units} is above ${SETTLE_COMPUTE_UNITS}`);

  const multisigPda = new PublicKey(want.multisig);
  const [proposal] = multisig.getProposalPda({ multisigPda, transactionIndex: want.transactionIndex });
  const [transaction] = multisig.getTransactionPda({ multisigPda, index: want.transactionIndex });
  if (execute === undefined || execute.program !== multisig.PROGRAM_ID.toBase58() || !startsWith(execute.data, EXECUTE_DISCRIMINATOR) || execute.data.length !== EXECUTE_DISCRIMINATOR.length) {
    return mismatch("the second instruction must be the club's Squads execute");
  }
  const [ms, prop, vtx, executor] = execute.accounts;
  if (ms !== want.multisig || prop !== proposal.toBase58() || vtx !== transaction.toBase58() || executor !== want.member) {
    return mismatch(`the execute runs another proposal (expected #${want.transactionIndex} of this club, executed by you)`);
  }
  if (execute.accounts.slice(4).includes(want.member)) return mismatch("the club's proposal would act on your wallet");

  if (rest.length !== 1) return mismatch(`expected exactly one delivery instruction, found ${rest.length}`);
  const [delivery] = rest;
  if (delivery === undefined || delivery.program !== RINGS_SHIELDED_POOL) return mismatch("the delivery must be the Rings pool and nothing else");
  if (delivery.accounts.includes(want.member)) return mismatch("the delivery names your wallet");
  if (!delivery.accounts.includes(want.dealer)) return mismatch("the delivery isn't the dealer's");
  return accept({ delivery: { data: delivery.data, accounts: delivery.accounts as string[] } });
}

/** True when the wallet handed back exactly the message it was given (A10, W1). */
export function sameMessage(sent: VersionedTransaction, returned: VersionedTransaction): boolean {
  const a = sent.message.serialize();
  const b = returned.message.serialize();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
