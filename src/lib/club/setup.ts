// Club setup step 2 (PRD §3.1.5): the vault registers its private address in the Rings
// user registry, through Squads proposal #1, so anyone (the dealer, Gloam) can pay it
// privately. Follows spike T1: buildRegistrationTransaction({ owner: vault, address,
// payer: vault }) with the address derived from the club key seed (src/lib/rings/vault.ts).
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import type { SprClient } from "@heliuslabs/spr/client";
import { buildRegistrationTransaction } from "@heliuslabs/spr/wallet";
import type { VaultView } from "@/lib/rings/vault";
import { buildApprove, buildVaultProposal, instructionsOf, proposalStatus, type ProposalStatus } from "@/lib/squads/instructions";

/** Registration is the first action of every club, so members know which proposal to check. */
export const SETUP_INDEX = 1n;

/** Rent for the 100-byte registry record (about 0.0016 SOL), with headroom. The vault pays it as the record's payer. */
export const VAULT_SETUP_LAMPORTS = 5_000_000;

export function fundVault(from: PublicKey, vault: PublicKey): TransactionInstruction {
  return SystemProgram.transfer({ fromPubkey: from, toPubkey: vault, lamports: VAULT_SETUP_LAMPORTS });
}

/** The registration the club key implies. `registered` when the registry already holds exactly this address. */
export async function expectedRegistration(client: SprClient, view: VaultView): Promise<TransactionInstruction[] | "registered"> {
  const tx = await buildRegistrationTransaction({ client, owner: view.vault, address: view.shieldedAddress, payer: view.vault });
  return tx === undefined ? "registered" : instructionsOf(tx);
}

/** Create proposal #1 for `inner` and cast the creator's approval, in one transaction. */
export async function proposeRegistration(
  connection: Connection,
  multisigPda: PublicKey,
  vaultPda: PublicKey,
  member: PublicKey,
  inner: readonly TransactionInstruction[],
): Promise<TransactionInstruction[]> {
  const proposal = await buildVaultProposal(connection, multisigPda, vaultPda, member, inner, null);
  if (proposal.transactionIndex !== SETUP_INDEX) {
    throw new Error(`this club already has ${proposal.transactionIndex - 1n} vote(s), so setup can't be its first`);
  }
  return [...proposal.instructions, buildApprove(multisigPda, SETUP_INDEX, member)];
}

export interface StoredInstruction {
  readonly program: string;
  readonly accounts: readonly string[];
  readonly data: Uint8Array;
}

/** Exact match: same programs, same accounts in order, same bytes. Anything else isn't this club's setup. */
export function sameInstructions(stored: readonly StoredInstruction[], expected: readonly TransactionInstruction[]): boolean {
  if (stored.length !== expected.length) return false;
  return stored.every((s, i) => {
    const e = expected[i];
    if (e === undefined || s.program !== e.programId.toBase58()) return false;
    if (s.accounts.length !== e.keys.length || s.accounts.some((a, j) => a !== e.keys[j]?.pubkey.toBase58())) return false;
    return s.data.length === e.data.length && s.data.every((b, j) => b === e.data[j]);
  });
}

export type SetupState =
  | { readonly kind: "registered" }
  | { readonly kind: "not_proposed"; readonly inner: TransactionInstruction[] }
  | { readonly kind: "pending"; readonly status: ProposalStatus; readonly approvedBy: readonly string[]; readonly threshold: number }
  | { readonly kind: "foreign"; readonly detail: string };

/** Reads the chain: is the vault registered, and if not, where does proposal #1 stand? */
export async function readSetup(connection: Connection, client: SprClient, view: VaultView, multisigPda: PublicKey): Promise<SetupState> {
  let inner: Awaited<ReturnType<typeof expectedRegistration>>;
  try {
    inner = await expectedRegistration(client, view);
  } catch (e) {
    if (codeOf(e) === "WALLET_USER_RECORD_KEYS_MISMATCH") {
      return { kind: "foreign", detail: "The club's account is registered with a different private address than this club key. Payments to it can't be read with your link." };
    }
    throw e;
  }
  if (inner === "registered") return { kind: "registered" };
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  if (BigInt(ms.transactionIndex.toString()) < SETUP_INDEX) return { kind: "not_proposed", inner };
  const [txPda] = multisig.getTransactionPda({ multisigPda, index: SETUP_INDEX });
  const info = await connection.getAccountInfo(txPda, "confirmed");
  let vtx: multisig.accounts.VaultTransaction;
  try {
    if (info === null) throw new Error("missing");
    [vtx] = multisig.accounts.VaultTransaction.fromAccountInfo(info);
  } catch {
    // Vote #1 was used for something else (a member vote, say): fail closed with words, not a decode error.
    return { kind: "foreign", detail: "The club's first vote isn't the setup of its private account, so this club can't be set up to take private payments. Start a new club and finish its setup before adding members." };
  }
  const keys = vtx.message.accountKeys.map((k) => k.toBase58());
  const stored = vtx.message.instructions.map((ix) => ({
    program: keys[ix.programIdIndex] ?? "",
    accounts: Array.from(ix.accountIndexes, (j) => keys[j] ?? ""),
    data: Uint8Array.from(ix.data),
  }));
  if (vtx.message.addressTableLookups.length > 0 || !sameInstructions(stored, inner)) {
    return { kind: "foreign", detail: "The club's first vote doesn't set up this club's private account. Don't approve it." };
  }
  const status = await proposalStatus(connection, multisigPda, SETUP_INDEX);
  const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: SETUP_INDEX });
  const approvedBy = status === "missing" ? [] : (await multisig.accounts.Proposal.fromAccountAddress(connection, proposalPda)).approved.map((k) => k.toBase58());
  return { kind: "pending", status, approvedBy, threshold: ms.threshold };
}

function codeOf(e: unknown): unknown {
  return e !== null && typeof e === "object" && "code" in e ? e.code : undefined;
}
