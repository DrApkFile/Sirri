// What the dealer reads from an approved, unexecuted club proposal (spike T7). Pure: the
// caller fetches the Squads VaultTransaction; this checks its shape and turns the one Rings
// `transact` instruction into the indexed-transaction preview the SDK's decrypt expects.
import { address, getAddressEncoder, type Address, type Signature } from "@solana/kit";
import type { Bytes16, Bytes32 } from "@heliuslabs/spr/interface";
import type { IndexedShieldedTransaction } from "@heliuslabs/spr/transaction";
import { X25519PublicKey } from "@heliuslabs/spr/keypair";
import { accept, refuse, type Result } from "@/core/errors";
import { COMPUTE_BUDGET, RINGS_SHIELDED_POOL } from "@/lib/squads/inspect";
import { DecodeError, type DecodedTransact } from "@/lib/rings/transactDecode";

/** Not on chain yet: the tree and signature are storage metadata the decrypt step doesn't check. */
const UNEXECUTED_SIGNATURE = "1".repeat(64) as Signature;
const UNKNOWN_TREE = "11111111111111111111111111111111" as Address;

export interface InnerInstruction {
  readonly programIdIndex: number;
  readonly accountIndexes: readonly number[];
  readonly data: Uint8Array;
}

export interface InnerMessage {
  readonly accountKeys: readonly string[];
  readonly instructions: readonly InnerInstruction[];
  readonly addressTableLookups: number;
}

export interface RingsInstruction {
  readonly data: Uint8Array;
  readonly accounts: readonly string[];
}

/**
 * Exactly one Rings pool instruction, plus optional compute-budget ones, and no lookup
 * tables (their accounts can't be checked without resolving them). Anything else could
 * move value the dealer can't see, so it is refused.
 */
export function onlyRingsInstruction(message: InnerMessage): Result<RingsInstruction> {
  if (message.addressTableLookups > 0) return refuse("PROPOSAL_WRONG_SHAPE", "proposal uses address lookup tables");
  const programs = message.instructions.map((ix) => message.accountKeys[ix.programIdIndex]);
  if (programs.some((p) => p !== RINGS_SHIELDED_POOL && p !== COMPUTE_BUDGET)) {
    return refuse("PROPOSAL_WRONG_SHAPE", "proposal runs a program other than the Rings pool and compute budget");
  }
  const rings = message.instructions.filter((_, i) => programs[i] === RINGS_SHIELDED_POOL);
  const [only] = rings;
  if (rings.length !== 1 || only === undefined) return refuse("PROPOSAL_WRONG_SHAPE", `expected exactly one Rings instruction, found ${rings.length}`);
  const accounts = only.accountIndexes.map((i) => message.accountKeys[i]);
  if (accounts.some((a) => a === undefined)) return refuse("PROPOSAL_WRONG_SHAPE", "Rings instruction names an account outside the message");
  return accept({ data: only.data, accounts: accounts as string[] });
}

/** An `account` owner tag means "the instruction's own account at that index", as the pool program reads it. */
function viewTagOf(output: DecodedTransact["outputs"][number], accounts: readonly string[]): Bytes32 {
  if (output.ownerTag.kind === "inline") return output.ownerTag.value as Bytes32;
  const owner = accounts[output.ownerTag.index];
  if (owner === undefined) throw new DecodeError(`ownerTag.index ${output.ownerTag.index} is outside the instruction's ${accounts.length} accounts`);
  return Uint8Array.from(getAddressEncoder().encode(address(owner))) as Bytes32;
}

function txViewingKeyOf(bytes: Uint8Array): X25519PublicKey {
  try {
    return X25519PublicKey.fromBytes(bytes);
  } catch (e) {
    throw new DecodeError(`txViewingPk is not a valid X25519 key: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** The decoded instruction shaped like the SDK's IndexedShieldedTransaction. Proven field by field against the indexer in T7. */
export function previewOf(decoded: DecodedTransact, accounts: readonly string[], slot: bigint): IndexedShieldedTransaction {
  return {
    slot,
    txSignature: UNEXECUTED_SIGNATURE,
    txViewingPublicKey: txViewingKeyOf(decoded.txViewingPk),
    salt: decoded.salt as Bytes16,
    outputSlots: decoded.outputs.map((o) => ({
      viewTag: viewTagOf(o, accounts),
      outputContext: { hash: o.utxoHash as Bytes32, tree: UNKNOWN_TREE, leafIndex: 0n },
      payload: o.data ?? new Uint8Array(0),
    })),
    messages: decoded.messages.map((m) => ({ viewTag: m.viewTag as Bytes32, data: m.data })),
    nullifiers: decoded.nullifiers.map((n) => n as Bytes32),
    proofless: false,
  };
}
