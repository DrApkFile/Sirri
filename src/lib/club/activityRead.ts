"use client";
// Reads the newest votes of each club this browser is in, straight from the Squads accounts
// (public, no club key needed). A club that can't be read is left out and reported, never guessed.
import * as multisig from "@sqds/multisig";
import { PublicKey, type Connection } from "@solana/web3.js";
import type { VoteEvent } from "@/lib/club/activity";
import { watchedIndexes } from "@/lib/club/pulse";

export async function readClubVotes(connection: Connection, club: { multisig: string; name: string }): Promise<VoteEvent[] | undefined> {
  try {
    const multisigPda = new PublicKey(club.multisig);
    const info = await connection.getAccountInfo(multisigPda, "confirmed");
    if (info === null) return undefined;
    const [ms] = multisig.accounts.Multisig.fromAccountInfo(info);
    const indexes = watchedIndexes(BigInt(ms.transactionIndex.toString()));
    if (indexes.length === 0) return [];
    const pdas = indexes.map((transactionIndex) => multisig.getProposalPda({ multisigPda, transactionIndex })[0]);
    const infos = await connection.getMultipleAccountsInfo(pdas, "confirmed");
    const out: VoteEvent[] = [];
    indexes.forEach((index, i) => {
      const p = infos[i];
      if (p === null || p === undefined) return;
      const [proposal] = multisig.accounts.Proposal.fromAccountInfo(p);
      const s = proposal.status;
      const atSec = "timestamp" in s ? Number(s.timestamp.toString()) : null;
      out.push({ club: club.multisig, clubName: club.name, index, status: s.__kind, atSec });
    });
    return out;
  } catch (e) {
    // One unreadable club must not blank the feed: the caller shows it as "—". Logged for the console only.
    console.warn("club votes read failed", club.multisig, e);
    return undefined;
  }
}
