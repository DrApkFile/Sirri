"use client";
// Reads the newest votes of each club this browser is in, straight from the Squads accounts
// (public, no club key needed). A club that can't be read is left out and reported, never guessed.
import * as multisig from "@sqds/multisig";
import { PublicKey, type AccountInfo, type Connection } from "@solana/web3.js";
import type { VoteEvent } from "@/lib/club/activity";
import { watchedIndexes } from "@/lib/club/pulse";

/** A vote's creator, from its vault transaction account; undefined for any other kind of vote. */
export function creatorOf(info: AccountInfo<Buffer> | null | undefined): string | undefined {
  if (info === null || info === undefined) return undefined;
  try {
    return multisig.accounts.VaultTransaction.fromAccountInfo(info)[0].creator.toBase58();
  } catch {
    return undefined; // a config or batch vote, or an account we can't parse: no name shown
  }
}

export async function readClubVotes(connection: Connection, club: { multisig: string; name: string }): Promise<VoteEvent[] | undefined> {
  try {
    const multisigPda = new PublicKey(club.multisig);
    const info = await connection.getAccountInfo(multisigPda, "confirmed");
    if (info === null) return undefined;
    const [ms] = multisig.accounts.Multisig.fromAccountInfo(info);
    const indexes = watchedIndexes(BigInt(ms.transactionIndex.toString()));
    if (indexes.length === 0) return [];
    const pdas = indexes.map((transactionIndex) => multisig.getProposalPda({ multisigPda, transactionIndex })[0]);
    const txPdas = indexes.map((index) => multisig.getTransactionPda({ multisigPda, index })[0]);
    const infos = await connection.getMultipleAccountsInfo([...pdas, ...txPdas], "confirmed");
    const out: VoteEvent[] = [];
    indexes.forEach((index, i) => {
      const p = infos[i];
      if (p === null || p === undefined) return;
      const [proposal] = multisig.accounts.Proposal.fromAccountInfo(p);
      const s = proposal.status;
      const atSec = "timestamp" in s ? Number(s.timestamp.toString()) : null;
      out.push({ club: club.multisig, clubName: club.name, index, status: s.__kind, atSec, creator: creatorOf(infos[indexes.length + i]) });
    });
    return out;
  } catch (e) {
    // One unreadable club must not blank the feed: the caller shows it as "—". Logged for the console only.
    console.warn("club votes read failed", club.multisig, e);
    return undefined;
  }
}
