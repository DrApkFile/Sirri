// Squads v4 (@sqds/multisig 2.1.4) instruction builders for the club. They only BUILD
// instructions: the caller signs with a browser wallet or, in scripts, a keypair.
// Proven by spikes T1, T4, T5, T6 (create, propose, approve, execute; 1.4M CU on execute).
import { Buffer } from "buffer";
import * as multisig from "@sqds/multisig";
import {
  type AccountInfo,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
} from "@solana/web3.js";
import {
  AccountRole,
  getCompiledTransactionMessageDecoder,
  getInstructionsFromCompiledTransactionMessage,
  type Transaction,
} from "@solana/kit";

export const SQUADS_PROGRAM_ID = multisig.PROGRAM_ID;
export const EXECUTE_COMPUTE_UNITS = 1_400_000;

export interface NewClub {
  readonly createKey: Keypair; // must co-sign the create transaction
  readonly multisigPda: PublicKey;
  readonly vaultPda: PublicKey;
  readonly instruction: TransactionInstruction;
}

export async function buildCreateClub(connection: Connection, creator: PublicKey, members: readonly PublicKey[], threshold: number): Promise<NewClub> {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > members.length) {
    throw new RangeError(`threshold ${threshold} must be between 1 and ${members.length}`);
  }
  const createKey = Keypair.generate();
  const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
  const [programConfigPda] = multisig.getProgramConfigPda({});
  const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfigPda);
  const instruction = multisig.instructions.multisigCreateV2({
    treasury: programConfig.treasury,
    creator,
    multisigPda,
    configAuthority: null,
    threshold,
    members: members.map((key) => ({ key, permissions: multisig.types.Permissions.all() })),
    timeLock: 0,
    createKey: createKey.publicKey,
    rentCollector: null,
  });
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
  return { createKey, multisigPda, vaultPda, instruction };
}

/**
 * Proposal for the vault to run `inner`. `memo` carries the dealer quote id for buys.
 * Returns the create + proposal instructions (one transaction when it fits; T5 measured
 * a Jupiter-size create at 808 B). Larger messages need the buffer path from the spikes.
 */
export async function buildVaultProposal(
  connection: Connection,
  multisigPda: PublicKey,
  vaultPda: PublicKey,
  creator: PublicKey,
  inner: readonly TransactionInstruction[],
  memo: string | null,
): Promise<{ transactionIndex: bigint; instructions: TransactionInstruction[] }> {
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: vaultPda, recentBlockhash: blockhash, instructions: [...inner] });
  return {
    transactionIndex,
    instructions: [
      multisig.instructions.vaultTransactionCreate({
        multisigPda,
        transactionIndex,
        creator,
        vaultIndex: 0,
        ephemeralSigners: 0,
        transactionMessage: message,
        ...(memo === null ? {} : { memo }),
      }),
      multisig.instructions.proposalCreate({ multisigPda, creator, transactionIndex }),
    ],
  };
}

/**
 * A vote to add `newMember` to the club with full permissions (D20): a Squads config transaction,
 * its proposal and the creator's own approval, in one transaction. Squads makes every vote still
 * open stale when a config change runs, so the UI says so before anyone proposes.
 */
export async function buildAddMemberProposal(
  connection: Connection,
  multisigPda: PublicKey,
  creator: PublicKey,
  newMember: PublicKey,
): Promise<{ transactionIndex: bigint; instructions: TransactionInstruction[] }> {
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  if (ms.members.some((m) => m.key.equals(newMember))) throw new RangeError("that wallet is already a member");
  // The club's setup is always vote #1 (src/lib/club/setup.ts SETUP_INDEX). A member vote before it
  // runs would take #1 or make the open setup vote stale, and the club could never be paid privately.
  if (!(await setupRan(connection, multisigPda))) throw new RangeError("Finish setting up the club first (the Home tab). Adding a member before that would block the setup vote.");
  const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;
  return {
    transactionIndex,
    instructions: [
      multisig.instructions.configTransactionCreate({
        multisigPda,
        transactionIndex,
        creator,
        actions: [{ __kind: "AddMember", newMember: { key: newMember, permissions: multisig.types.Permissions.all() } }],
      }),
      multisig.instructions.proposalCreate({ multisigPda, creator, transactionIndex }),
      multisig.instructions.proposalApprove({ multisigPda, transactionIndex, member: creator }),
    ],
  };
}

/** Whether the club's vote #1, its setup, has run. */
export async function setupRan(connection: Connection, multisigPda: PublicKey): Promise<boolean> {
  const [pda] = multisig.getProposalPda({ multisigPda, transactionIndex: 1n });
  const info = await connection.getAccountInfo(pda, "confirmed");
  return info !== null && multisig.accounts.Proposal.fromAccountInfo(info)[0].status.__kind === "Executed";
}

/** Runs an approved add-member vote. Anyone in the club can send it once it has enough approvals. */
export function buildConfigExecute(multisigPda: PublicKey, transactionIndex: bigint, member: PublicKey): TransactionInstruction {
  return multisig.instructions.configTransactionExecute({ multisigPda, transactionIndex, member, rentPayer: member });
}

/** The wallets an add-member vote would add, or undefined when the vote is not a config change. */
export function addedMembers(info: AccountInfo<Buffer>): string[] | undefined {
  try {
    const [ctx] = multisig.accounts.ConfigTransaction.fromAccountInfo(info);
    const added: string[] = [];
    for (const a of ctx.actions) {
      if (a.__kind !== "AddMember") return undefined; // some other settings change: not ours to describe
      added.push(a.newMember.key.toBase58());
    }
    return added.length === 0 ? undefined : added;
  } catch {
    return undefined; // a vault transaction (a buy or cash-out), or unreadable
  }
}

export function buildApprove(multisigPda: PublicKey, transactionIndex: bigint, member: PublicKey): TransactionInstruction {
  return multisig.instructions.proposalApprove({ multisigPda, transactionIndex, member });
}

/** A member's vote to end an open buy (Squads rejects it once approval can't reach the threshold). */
export function buildReject(multisigPda: PublicKey, transactionIndex: bigint, member: PublicKey): TransactionInstruction {
  return multisig.instructions.proposalReject({ multisigPda, transactionIndex, member });
}

/** A member's vote to cancel an approved buy (Squads cancels it at the threshold). V2 reallocates for member changes. */
export function buildCancel(multisigPda: PublicKey, transactionIndex: bigint, member: PublicKey): TransactionInstruction {
  return multisig.instructions.proposalCancelV2({ multisigPda, transactionIndex, member });
}

export async function buildExecute(connection: Connection, multisigPda: PublicKey, transactionIndex: bigint, member: PublicKey) {
  const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda, transactionIndex, member });
  return { instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: EXECUTE_COMPUTE_UNITS }), instruction], lookupTableAccounts };
}

export type ProposalStatus = "draft" | "active" | "rejected" | "approved" | "executing" | "executed" | "cancelled" | "missing";

export async function proposalStatus(connection: Connection, multisigPda: PublicKey, transactionIndex: bigint): Promise<ProposalStatus> {
  const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex });
  const info = await connection.getAccountInfo(proposalPda, "confirmed");
  if (info === null) return "missing";
  const [proposal] = multisig.accounts.Proposal.fromAccountInfo(info);
  const kind = proposal.status.__kind;
  switch (kind) {
    case "Draft": return "draft";
    case "Active": return "active";
    case "Rejected": return "rejected";
    case "Approved": return "approved";
    case "Executing": return "executing";
    case "Executed": return "executed";
    case "Cancelled": return "cancelled";
    default: {
      const never: never = kind;
      throw new Error(`unknown Squads proposal status ${String(never)}`);
    }
  }
}

/** Pulls instructions out of a version-1 transaction an SDK built, so Squads can run them. */
export function instructionsOf(tx: Transaction): TransactionInstruction[] {
  const compiled = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  return getInstructionsFromCompiledTransactionMessage(compiled).map(
    (ix) =>
      new TransactionInstruction({
        programId: new PublicKey(ix.programAddress),
        keys: (ix.accounts ?? []).map((a) => ({
          pubkey: new PublicKey(a.address),
          isSigner: a.role === AccountRole.READONLY_SIGNER || a.role === AccountRole.WRITABLE_SIGNER,
          isWritable: a.role === AccountRole.WRITABLE || a.role === AccountRole.WRITABLE_SIGNER,
        })),
        data: Buffer.from(ix.data ?? new Uint8Array()),
      }),
  );
}
