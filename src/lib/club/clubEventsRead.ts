"use client";
// Reads what the club events are built from: the newest votes on chain (status, time and
// creator, in two batched account reads) and each buy's attached price (through the club's own
// dealer route, with the club key as the guard). A price, once attached, never changes, and a
// finished vote with none never gets one, so both are kept for the visit.
import * as multisig from "@sqds/multisig";
import { PublicKey, type Connection } from "@solana/web3.js";
import { fetchAttached } from "@/lib/club/buy";
import { SETUP_INDEX } from "@/lib/club/setup";
import { creatorOf } from "./activityRead";
import type { BuyTerms, VoteRecord } from "./clubEvents";

/** How many of the newest votes the chat room and the past votes list cover. */
export const EVENT_VOTES = 25n;
const FINAL = new Set(["Executed", "Cancelled", "Rejected"]);
const priceCache = new Map<string, BuyTerms | null>();

/** The newest votes after setup, oldest first. Throws when the club can't be read (the caller keeps what it had). */
export async function readVoteRecords(connection: Connection, multisigAddr: string): Promise<VoteRecord[]> {
  const multisigPda = new PublicKey(multisigAddr);
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda, "confirmed");
  const last = BigInt(ms.transactionIndex.toString());
  const indexes: bigint[] = [];
  for (let i = last; i > SETUP_INDEX && i > last - EVENT_VOTES; i--) indexes.push(i);
  if (indexes.length === 0) return [];
  const proposals = indexes.map((transactionIndex) => multisig.getProposalPda({ multisigPda, transactionIndex })[0]);
  const transactions = indexes.map((index) => multisig.getTransactionPda({ multisigPda, index })[0]);
  const infos = await connection.getMultipleAccountsInfo([...proposals, ...transactions], "confirmed");
  const out: VoteRecord[] = [];
  indexes.forEach((index, i) => {
    const p = infos[i];
    if (p === null || p === undefined) return;
    const s = multisig.accounts.Proposal.fromAccountInfo(p)[0].status;
    out.push({ index, status: s.__kind, atSec: "timestamp" in s ? Number(s.timestamp.toString()) : null, creator: creatorOf(infos[indexes.length + i]) });
  });
  return out.reverse();
}

/** Each vote's attached buy price, keyed by vote index. A vote that is a cash-out is skipped. */
export async function readBuyTerms(multisigAddr: string, votes: readonly VoteRecord[], cashOuts: ReadonlySet<string>, seed: Uint8Array): Promise<Map<string, BuyTerms>> {
  const out = new Map<string, BuyTerms>();
  await Promise.all(
    votes.map(async (v) => {
      const i = v.index.toString();
      if (cashOuts.has(i)) return;
      const key = `${multisigAddr}:${i}`;
      const cached = priceCache.get(key);
      if (cached !== undefined) {
        if (cached !== null) out.set(i, cached);
        return;
      }
      const r = await fetchAttached(multisigAddr, v.index, [seed]);
      if (r.ok) {
        const terms: BuyTerms = { usdMicro: BigInt(r.value.terms.usdMicro), assetMint: r.value.quote.assetMint, label: r.value.terms.asset.label, boundAtSec: r.value.boundAtSec };
        priceCache.set(key, terms);
        out.set(i, terms);
      } else if (r.code === "QUOTE_NOT_ATTACHED" && FINAL.has(v.status)) {
        priceCache.set(key, null); // finished without a price: it never gets one
      }
    }),
  );
  return out;
}
