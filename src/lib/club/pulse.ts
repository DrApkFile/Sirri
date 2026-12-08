// A cheap read of "did anything happen in this club?", for the club page's 15 s poll: the
// multisig's vote counter, the state of the newest votes (status and who voted), and how many
// share records the server holds. Any change means another member acted: the page re-reads
// the votes at once and the whole club with the indexer caught up to the slot it was seen at.
import * as multisig from "@sqds/multisig";
import { PublicKey, type Connection } from "@solana/web3.js";
import { z } from "zod";
import { apiFetch } from "@/lib/club/apiFetch";
import { ledgerId } from "@/lib/club/ledger";

/** How many of the newest votes the pulse watches (the votes list shows at most this many). */
export const PULSE_VOTES = 10n;

export interface VoteState {
  readonly index: bigint;
  /** Squads status kind, or "missing" when the proposal account doesn't exist (yet). */
  readonly status: string;
  readonly approved: number;
  readonly rejected: number;
  readonly cancelled: number;
}

export interface Pulse {
  readonly key: string;
  /** The slot the chain part was read at: a re-read must see at least this. */
  readonly slot: number;
}

/** Pure: one string that changes whenever a vote is created, voted on, cancelled or run, or a share is recorded. */
export function pulseKey(transactionIndex: bigint, votes: readonly VoteState[], ledgerEntries: number): string {
  const v = [...votes].sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0)).map((s) => `${s.index}:${s.status}:${s.approved}/${s.rejected}/${s.cancelled}`);
  return [`tx${transactionIndex}`, ...v, `ledger${ledgerEntries}`].join("|");
}

/** Pure: the vote indexes to watch, newest first, never index 0. */
export function watchedIndexes(transactionIndex: bigint, newest: bigint = PULSE_VOTES): bigint[] {
  const out: bigint[] = [];
  for (let i = transactionIndex; i > 0n && i > transactionIndex - newest; i--) out.push(i);
  return out;
}

const LedgerCount = z.object({ entries: z.array(z.unknown()) });

/** Reads the pulse. Undefined when any part can't be read: a failed read never counts as a change. */
export async function readPulse(connection: Connection, multisigAddr: string, seed: Uint8Array): Promise<Pulse | undefined> {
  try {
    const multisigPda = new PublicKey(multisigAddr);
    const [msInfo, ledgerRes] = await Promise.all([connection.getAccountInfoAndContext(multisigPda, "confirmed"), apiFetch(`/api/ledger/${await ledgerId(seed)}`, { method: "GET" }, [seed])]);
    if (msInfo.value === null || !ledgerRes.ok) return undefined;
    const ledger = LedgerCount.safeParse(await ledgerRes.json());
    if (!ledger.success) return undefined;
    const [ms] = multisig.accounts.Multisig.fromAccountInfo(msInfo.value);
    const last = BigInt(ms.transactionIndex.toString());
    const indexes = watchedIndexes(last);
    const pdas = indexes.map((transactionIndex) => multisig.getProposalPda({ multisigPda, transactionIndex })[0]);
    const infos = pdas.length === 0 ? [] : await connection.getMultipleAccountsInfo(pdas, "confirmed");
    const votes = indexes.map((index, i): VoteState => {
      const info = infos[i];
      if (info === null || info === undefined) return { index, status: "missing", approved: 0, rejected: 0, cancelled: 0 };
      const [p] = multisig.accounts.Proposal.fromAccountInfo(info);
      return { index, status: p.status.__kind, approved: p.approved.length, rejected: p.rejected.length, cancelled: p.cancelled.length };
    });
    return { key: pulseKey(last, votes, ledger.data.entries.length), slot: msInfo.context.slot };
  } catch (e) {
    // A failed pulse is not a change; the regular re-read still runs. Logged for the console only.
    console.warn("club pulse read failed", e);
    return undefined;
  }
}
