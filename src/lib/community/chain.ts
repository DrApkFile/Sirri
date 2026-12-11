// Public chain facts about listed clubs, read by the server: member count and votes from the
// Squads multisig account, age and recent activity from its signature history, and who created
// it (an example club is one Sirri's operator created). Anything that
// can't be read is null (shown as "—"). Cached for a minute so the page can't drive RPC load.
import "server-only";
import * as multisig from "@sqds/multisig";
import { Connection, PublicKey, type ConfirmedSignatureInfo } from "@solana/web3.js";
import { readServerEnv } from "@/config/env";
import { activeDaysIn7, type ChainFacts, type Listed } from "./listing";
import { creatorOf, isExampleCreator, type PlainInstruction } from "@/lib/demo/operator";

const PAGE = 1000;
const CACHE_MS = 60_000;

export interface ClubChain {
  readonly facts: Map<string, ChainFacts>;
  /** The dealer-priced buys whose vote was carried out, as transaction indices (null: unreadable). */
  readonly executedBuys: Map<string, ReadonlySet<bigint> | null>;
}

export function serverConnection(): Connection | undefined {
  const env = readServerEnv();
  if (!env.ok || env.value.HELIUS_API_KEY === undefined) return undefined;
  return new Connection(`https://${env.value.NEXT_PUBLIC_SOLANA_RINGS_NETWORK}.helius-rpc.com/?api-key=${env.value.HELIUS_API_KEY}`, "confirmed");
}

/** The multisig's member addresses, or undefined if it isn't a readable Squads multisig. */
export async function multisigMembers(connection: Connection, address: string): Promise<string[] | undefined> {
  try {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, new PublicKey(address));
    return ms.members.map((m) => m.key.toBase58());
  } catch {
    return undefined; // not a multisig, or the read failed: the caller refuses
  }
}

/** Creators never change, so a creator once read is kept for the life of the server. */
const creators = new Map<string, string>();

/**
 * Who created this multisig, from its first transaction (the oldest signature, when the whole
 * history fits one page). Undefined when it can't be read: the club is then neither counted as an
 * example nor as a real club.
 */
export async function readCreator(connection: Connection, address: string, sigs?: readonly ConfirmedSignatureInfo[]): Promise<string | undefined> {
  const known = creators.get(address);
  if (known !== undefined) return known;
  try {
    const history = sigs ?? (await connection.getSignaturesForAddress(new PublicKey(address), { limit: PAGE }));
    const first = history.length < PAGE ? history[history.length - 1] : undefined;
    if (first === undefined) return undefined;
    const tx = await connection.getTransaction(first.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (tx === null) return undefined;
    const keys = tx.transaction.message.getAccountKeys(tx.meta?.loadedAddresses === undefined ? {} : { accountKeysFromLookups: tx.meta.loadedAddresses });
    const instructions: PlainInstruction[] = tx.transaction.message.compiledInstructions.map((ix) => ({
      programId: keys.get(ix.programIdIndex)?.toBase58() ?? "",
      accounts: ix.accountKeyIndexes.map((i) => keys.get(i)?.toBase58() ?? ""),
      data: ix.data,
    }));
    const creator = creatorOf(address, instructions);
    if (creator !== undefined) creators.set(address, creator);
    return creator;
  } catch (e) {
    console.warn("creator read failed", address, e); // unknown: not labelled, not counted as real
    return undefined;
  }
}

/** Which of these buys' votes were carried out on chain, or null if they can't be read. */
async function executedOf(connection: Connection, key: PublicKey, indices: readonly bigint[]): Promise<Set<bigint> | null> {
  const executed = new Set<bigint>();
  if (indices.length === 0) return executed;
  const pdas = indices.map((transactionIndex) => multisig.getProposalPda({ multisigPda: key, transactionIndex })[0]);
  try {
    for (let i = 0; i < pdas.length; i += 100) {
      const infos = await connection.getMultipleAccountsInfo(pdas.slice(i, i + 100));
      infos.forEach((info, j) => {
        const index = indices[i + j];
        // A proposal that was closed or never made isn't counted.
        if (info !== null && index !== undefined && multisig.accounts.Proposal.fromAccountInfo(info)[0].status.__kind === "Executed") executed.add(index);
      });
    }
    return executed;
  } catch {
    return null; // unreadable: shown as "—"
  }
}

async function factsOf(connection: Connection, address: string, buyIndices: readonly bigint[]): Promise<{ facts: ChainFacts; executed: Set<bigint> | null }> {
  const key = new PublicKey(address);
  const [ms, sigs, executed] = await Promise.all([
    multisig.accounts.Multisig.fromAccountAddress(connection, key).catch(() => undefined),
    connection.getSignaturesForAddress(key, { limit: PAGE }).catch(() => undefined),
    executedOf(connection, key, buyIndices),
  ]);
  const times = (sigs ?? []).map((s) => s.blockTime).filter((t): t is number => typeof t === "number");
  const creator = sigs === undefined ? undefined : await readCreator(connection, address, sigs);
  return {
    facts: {
      members: ms === undefined ? null : ms.members.length,
      votes: ms === undefined ? null : Number(ms.transactionIndex),
      // The oldest signature is the creation only if the whole history fit in one page.
      createdAtSec: sigs !== undefined && sigs.length < PAGE && times.length > 0 ? Math.min(...times) : null,
      lastActiveSec: times.length > 0 ? Math.max(...times) : null,
      // Within one page of history: a club with over 1,000 transactions in a week counts only those.
      activeDays7: sigs === undefined ? null : activeDaysIn7(times, Math.floor(Date.now() / 1000)),
      buysCompleted: executed === null ? null : executed.size,
      example: isExampleCreator(creator) ?? null,
    },
    executed,
  };
}

let cached: { at: number; key: string; value: ClubChain } | undefined;

export async function readClubChain(listed: readonly Pick<Listed, "multisig">[], buyIndices: ReadonlyMap<string, readonly bigint[]> = new Map()): Promise<ClubChain> {
  const key = [...listed.map((l) => l.multisig).sort(), ...[...buyIndices].map(([m, i]) => `${m}:${i.join("/")}`).sort()].join(",");
  if (cached !== undefined && cached.key === key && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value: ClubChain = { facts: new Map(), executedBuys: new Map() };
  const connection = serverConnection();
  if (connection !== undefined) {
    const read = await Promise.all(listed.map(async (l) => [l.multisig, await factsOf(connection, l.multisig, buyIndices.get(l.multisig) ?? [])] as const));
    for (const [m, r] of read) {
      value.facts.set(m, r.facts);
      value.executedBuys.set(m, r.executed);
    }
  }
  cached = { at: Date.now(), key, value };
  return value;
}

export function forgetClubChain(): void {
  cached = undefined;
}
