// Squads v4 helpers: create a club multisig and run any instructions as the vault,
// through propose → approve (by each member) → execute (or stop after approval, for T9). Uses the transaction-buffer
// path automatically when the wrapped message is too big for one create transaction.
import * as multisig from "@sqds/multisig";
import { createHash } from "node:crypto";
import { Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction, ComputeBudgetProgram,
  TransactionInstruction, type AddressLookupTableAccount } from "@solana/web3.js";
import { confirmByPolling } from "./common.js";

const PROGRAM_ID = multisig.PROGRAM_ID;
const MAX_TX = 1232;

export async function sendWeb3(connection: Connection, ixs: TransactionInstruction[], signers: Keypair[],
  luts: AddressLookupTableAccount[] = []): Promise<{ signature: string; size: number }> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: signers[0]!.publicKey, recentBlockhash: blockhash, instructions: ixs })
    .compileToV0Message(luts);
  const tx = new VersionedTransaction(message);
  tx.sign(signers);
  const size = tx.serialize().length;
  const signature = await connection.sendTransaction(tx, { skipPreflight: false });
  const res = await confirmByPolling(connection, signature, lastValidBlockHeight);
  if (res.err) throw new Error(`tx ${signature} failed: ${JSON.stringify(res.err)}`);
  return { signature, size };
}

/** Serialized size of a v0 transaction, without sending it (throws if it can't even encode). */
export function sizeOf(payer: PublicKey, ixs: TransactionInstruction[], signerCount: number, luts: AddressLookupTableAccount[] = []): number {
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message(luts);
  try { return new VersionedTransaction(message).serialize().length; }
  catch { return message.serialize().length + 1 + 64 * signerCount; }
}

export async function createClub(connection: Connection, creator: Keypair, members: PublicKey[], threshold: number) {
  const createKey = Keypair.generate();
  const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
  const [programConfigPda] = multisig.getProgramConfigPda({});
  const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfigPda);
  const ix = multisig.instructions.multisigCreateV2({
    treasury: programConfig.treasury, creator: creator.publicKey, multisigPda, configAuthority: null, threshold,
    members: members.map((key) => ({ key, permissions: multisig.types.Permissions.all() })),
    timeLock: 0, createKey: createKey.publicKey, rentCollector: null,
  });
  const { signature } = await sendWeb3(connection, [ix], [creator, createKey]);
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
  return { multisigPda, vaultPda, signature };
}

export interface ApprovedProposal { index: bigint; createPath: "direct" | "buffer"; createSigs: string[]; proposalSig: string;
  approveSigs: string[]; messageBytes: number; }
export interface VaultRun extends ApprovedProposal { executeSig: string; executeSize: number; secondsBetweenBuildAndExecute: number; }

/**
 * Wraps `ixs` in a vault transaction + proposal and has every approver approve it. Does NOT execute
 * (T9 executes inside the dealer's combined transaction). The first approver creates the proposal.
 * `delayBeforeLastApproveMs` simulates a friend approving later (proof-staleness test).
 */
export async function proposeAndApprove(connection: Connection, multisigPda: PublicKey, vaultPda: PublicKey,
  ixs: TransactionInstruction[], approvers: Keypair[], delayBeforeLastApproveMs = 0): Promise<ApprovedProposal> {
  const creator = approvers[0]!;
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  const index = BigInt(ms.transactionIndex.toString()) + 1n;
  const { blockhash } = await connection.getLatestBlockhash();
  const message = new TransactionMessage({ payerKey: vaultPda, recentBlockhash: blockhash, instructions: ixs });
  const messageBytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({ message, vaultPda });

  const createSigs: string[] = [];
  let createPath: "direct" | "buffer" = "direct";
  const direct = multisig.instructions.vaultTransactionCreate({ multisigPda, transactionIndex: index, creator: creator.publicKey,
    vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message });
  if (sizeOf(creator.publicKey, [direct], 1) <= MAX_TX) {
    createSigs.push((await sendWeb3(connection, [direct], [creator])).signature);
  } else {
    createPath = "buffer";
    const bufferIndex = 0;
    // Seeds per Squads v4 program: ["multisig", multisig, "transaction_buffer", creator, buffer_index]. Unverified against IDL.
    const [bufferPda] = PublicKey.findProgramAddressSync([Buffer.from("multisig"), multisigPda.toBuffer(),
      Buffer.from("transaction_buffer"), creator.publicKey.toBuffer(), Buffer.from([bufferIndex])], PROGRAM_ID);
    const hash = Array.from(createHash("sha256").update(messageBytes).digest());
    const CHUNK = 800;
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < messageBytes.length; i += CHUNK) chunks.push(messageBytes.slice(i, i + CHUNK));
    createSigs.push((await sendWeb3(connection, [multisig.generated.createTransactionBufferCreateInstruction(
      { multisig: multisigPda, transactionBuffer: bufferPda, creator: creator.publicKey, rentPayer: creator.publicKey },
      { args: { bufferIndex, vaultIndex: 0, finalBufferHash: hash, finalBufferSize: messageBytes.length, buffer: chunks[0]! } })], [creator])).signature);
    for (const chunk of chunks.slice(1)) {
      createSigs.push((await sendWeb3(connection, [multisig.generated.createTransactionBufferExtendInstruction(
        { multisig: multisigPda, transactionBuffer: bufferPda, creator: creator.publicKey }, { args: { buffer: chunk } })], [creator])).signature);
    }
    const [transactionPda] = multisig.getTransactionPda({ multisigPda, index });
    createSigs.push((await sendWeb3(connection, [multisig.generated.createVaultTransactionCreateFromBufferInstruction({
      vaultTransactionCreateItemMultisig: multisigPda, vaultTransactionCreateItemTransaction: transactionPda,
      vaultTransactionCreateItemCreator: creator.publicKey, vaultTransactionCreateItemRentPayer: creator.publicKey,
      vaultTransactionCreateItemSystemProgram: new PublicKey("11111111111111111111111111111111"),
      transactionBuffer: bufferPda, creator: creator.publicKey,
    }, { args: { vaultIndex: 0, ephemeralSigners: 0, transactionMessage: new Uint8Array(6).fill(0), memo: null } })], [creator])).signature);
  }

  const proposalSig = (await sendWeb3(connection, [multisig.instructions.proposalCreate({ multisigPda, creator: creator.publicKey, transactionIndex: index })], [creator])).signature;
  const approveSigs: string[] = [];
  for (const [i, member] of approvers.entries()) {
    if (i === approvers.length - 1 && delayBeforeLastApproveMs > 0) await new Promise((r) => setTimeout(r, delayBeforeLastApproveMs));
    approveSigs.push((await sendWeb3(connection, [multisig.instructions.proposalApprove({ multisigPda, transactionIndex: index, member: member.publicKey })], [member])).signature);
  }
  return { index, createPath, createSigs, proposalSig, approveSigs, messageBytes: messageBytes.length };
}

/**
 * Runs `ixs` as the vault: propose, approve (by each member), execute. The first approver also
 * creates and executes. `beforeExecute` sees the approved, unexecuted proposal (T7's dealer read).
 */
export async function runAsVault(connection: Connection, multisigPda: PublicKey, vaultPda: PublicKey,
  ixs: TransactionInstruction[], approvers: Keypair[], builtAt: number, delayBeforeLastApproveMs = 0,
  beforeExecute?: (index: bigint) => Promise<void>): Promise<VaultRun> {
  const creator = approvers[0]!;
  const approved = await proposeAndApprove(connection, multisigPda, vaultPda, ixs, approvers, delayBeforeLastApproveMs);
  if (beforeExecute) await beforeExecute(approved.index);
  const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda, transactionIndex: approved.index, member: creator.publicKey });
  const exec = await sendWeb3(connection, [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), instruction], [creator], lookupTableAccounts);
  return { ...approved, executeSig: exec.signature, executeSize: exec.size,
    secondsBetweenBuildAndExecute: Math.round((Date.now() - builtAt) / 1000) };
}
