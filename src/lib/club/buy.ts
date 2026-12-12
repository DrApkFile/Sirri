"use client";
// A club buy from the member's browser (PRD §3.3, D7): price it, propose and attach the
// quote, list buys waiting for votes, and complete one with the dealer's settlement after
// checking it (A11) and what it delivers, decrypted with the club key.
import { z } from "zod";
import { Buffer } from "buffer";
import * as multisig from "@sqds/multisig";
import { PublicKey, TransactionMessage, VersionedTransaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import type { SprClient } from "@heliuslabs/spr/client";
import { REFUSAL_CODES, accept, refuse, type Result } from "@/core/errors";
import { apiFetch } from "@/lib/club/apiFetch";
import { checkSettlementTransaction } from "@/lib/dealer/settleCheck";
import { allMirrors } from "@/lib/dealer/inventory";
import { deliveredToVault } from "@/lib/club/delivery";
import { buildVaultTransfer, SOL_MINT, type VaultView } from "@/lib/rings/vault";
import { addedMembers, buildApprove, buildVaultProposal, instructionsOf, proposalStatus, type ProposalStatus } from "@/lib/squads/instructions";
import { SETUP_INDEX } from "@/lib/club/setup";

const Digits = z.string().regex(/^(0|[1-9]\d*)$/);
const Terms = z.object({
  usdMicro: Digits,
  spreadBps: z.number().int(),
  asset: z.object({ symbol: z.string(), label: z.string(), usd: z.string(), source: z.string(), pricedAtSec: z.number().int() }),
  pay: z.object({ symbol: z.string(), usd: z.string(), source: z.string(), pricedAtSec: z.number().int() }),
});
const Quote = z.object({ id: z.string(), club: z.string(), assetMint: z.string(), assetUnits: Digits, payMint: z.string(), payUnits: Digits, expiresAtSec: z.number().int() });
const QuoteReply = z.object({ quote: Quote, sig: z.string(), dealer: z.string(), settleWindowSec: z.number().int(), terms: Terms });
const AttachedReply = z.object({ quote: Quote, terms: Terms, boundAtSec: z.number().int(), vault: z.string() });
const SettleReply = z.object({ transaction: z.string(), lastValidBlockHeight: Digits, dealer: z.string() });
const Problem = z.object({ error: z.enum(REFUSAL_CODES), detail: z.string() });

export type QuoteOffer = z.infer<typeof QuoteReply>;
export type AttachedBuy = z.infer<typeof AttachedReply>;

export async function readReply<T>(res: Response, schema: z.ZodType<T>): Promise<Result<T>> {
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return refuse("DEALER_UNAVAILABLE", `the server answered HTTP ${res.status} without JSON`);
  }
  if (res.ok) {
    const parsed = schema.safeParse(json);
    return parsed.success ? accept(parsed.data) : refuse("DEALER_UNAVAILABLE", "the dealer answered in an unexpected way");
  }
  const p = Problem.safeParse(json);
  return p.success ? refuse(p.data.error, p.data.detail) : refuse("DEALER_UNAVAILABLE", `HTTP ${res.status}`);
}

export async function requestQuote(club: string, assetMint: string, usd: string, seeds: readonly Uint8Array[]): Promise<Result<QuoteOffer>> {
  return readReply(await apiFetch("/api/dealer/quote", { method: "POST", json: { club, assetMint, usd } }, seeds), QuoteReply);
}

const V0_LIMIT = 1_232;
/** Squads permission bit for voting (Initiate 1, Vote 2, Execute 4). */
const VOTE_PERMISSION = 2;

function fitsOneTransaction(payer: PublicKey, instructions: TransactionInstruction[]): boolean {
  try {
    const message = new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions }).compileToV0Message();
    return new VersionedTransaction(message).serialize().length <= V0_LIMIT;
  } catch (e) {
    if (e instanceof RangeError) return false; // web3.js throws past 1,232 bytes
    throw e;
  }
}

/**
 * A proposal for the vault to pay `amount` of `asset` (SOL when omitted) privately to
 * `recipient` (proof built now, T1), plus this member's approval. One transaction when it
 * fits, else two (create, then proposal + approval).
 */
export async function buildPaymentProposal(
  connection: Connection,
  client: SprClient,
  view: VaultView,
  multisigPda: PublicKey,
  member: PublicKey,
  recipient: string,
  amount: bigint,
): Promise<{ transactionIndex: bigint; batches: TransactionInstruction[][] }> {
  const payment = await buildVaultTransfer(client, view, recipient, amount);
  const vaultPda = new PublicKey(view.vault);
  const proposal = await buildVaultProposal(connection, multisigPda, vaultPda, member, instructionsOf(payment), null);
  const [create, open] = proposal.instructions;
  if (create === undefined || open === undefined) throw new Error("the proposal builder returned no instructions");
  const approve = buildApprove(multisigPda, proposal.transactionIndex, member);
  const all = [create, open, approve];
  return { transactionIndex: proposal.transactionIndex, batches: fitsOneTransaction(member, all) ? [all] : [[create], [open, approve]] };
}

/** A buy's proposal: the vault pays the dealer exactly the quoted amount. */
export function buildBuyProposal(
  connection: Connection,
  client: SprClient,
  view: VaultView,
  multisigPda: PublicKey,
  member: PublicKey,
  offer: QuoteOffer,
): Promise<{ transactionIndex: bigint; batches: TransactionInstruction[][] }> {
  return buildPaymentProposal(connection, client, view, multisigPda, member, offer.dealer, BigInt(offer.quote.payUnits));
}

export async function attachQuote(offer: QuoteOffer, multisigAddr: string, transactionIndex: bigint, seeds: readonly Uint8Array[]): Promise<Result<true>> {
  const res = await apiFetch(
    "/api/dealer/bind",
    { method: "POST", json: { quoteId: offer.quote.id, sig: offer.sig, multisig: multisigAddr, transactionIndex: transactionIndex.toString() } },
    seeds,
  );
  const r = await readReply(res, z.object({ attached: z.literal(true) }));
  return r.ok ? accept(true) : r;
}

export async function fetchAttached(multisigAddr: string, transactionIndex: bigint, seeds: readonly Uint8Array[]): Promise<Result<AttachedBuy>> {
  return readReply(await apiFetch(`/api/dealer/bind?multisig=${multisigAddr}&index=${transactionIndex.toString()}`, { method: "GET" }, seeds), AttachedReply);
}

export interface OpenProposal {
  readonly index: bigint;
  readonly status: ProposalStatus;
  readonly approvedBy: readonly string[];
  readonly rejectedBy: readonly string[];
  readonly cancelledBy: readonly string[];
  readonly threshold: number;
  /** Members who can vote. */
  readonly voters: number;
  /** Set when this vote adds members (a settings change, D20), not a buy or cash-out. */
  readonly addsMembers?: readonly string[];
}

/** Proposals after setup that are still open for votes or approved and waiting, newest first. */
export async function openProposals(connection: Connection, multisigPda: PublicKey, newest = 10n): Promise<OpenProposal[]> {
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  const last = BigInt(ms.transactionIndex.toString());
  const voters = ms.members.filter((m) => (m.permissions.mask & VOTE_PERMISSION) !== 0).length;
  // When a settings change runs, Squads makes every vote at or below this index stale: an open vote
  // there can no longer be approved, and a settings vote can no longer run. An approved buy still can.
  const stale = BigInt(ms.staleTransactionIndex.toString());
  const out: OpenProposal[] = [];
  for (let i = last; i > SETUP_INDEX && i > last - newest; i--) {
    const status = await proposalStatus(connection, multisigPda, i);
    if (status !== "active" && status !== "approved") continue;
    const [pda] = multisig.getProposalPda({ multisigPda, transactionIndex: i });
    const proposal = await multisig.accounts.Proposal.fromAccountAddress(connection, pda);
    const [txPda] = multisig.getTransactionPda({ multisigPda, index: i });
    const txInfo = await connection.getAccountInfo(txPda, "confirmed");
    const addsMembers = txInfo === null ? undefined : addedMembers(txInfo);
    if (i <= stale && (status === "active" || addsMembers !== undefined)) continue;
    out.push({
      ...(addsMembers === undefined ? {} : { addsMembers }),
      index: i,
      status,
      approvedBy: proposal.approved.map((k) => k.toBase58()),
      rejectedBy: proposal.rejected.map((k) => k.toBase58()),
      cancelledBy: proposal.cancelled.map((k) => k.toBase58()),
      threshold: ms.threshold,
      voters,
    });
  }
  return out;
}

export interface CheckedSettlementTx {
  readonly tx: VersionedTransaction;
  readonly lastValidBlockHeight: number;
}

/** Asks the dealer for its signed settlement and checks it before any wallet sees it (A11). */
export async function requestCheckedSettlement(
  connection: Connection,
  client: SprClient,
  view: VaultView,
  multisigAddr: string,
  transactionIndex: bigint,
  member: string,
  attached: AttachedBuy,
  seeds: readonly Uint8Array[],
): Promise<Result<CheckedSettlementTx>> {
  const res = await apiFetch("/api/dealer/settle", { method: "POST", json: { multisig: multisigAddr, transactionIndex: transactionIndex.toString(), member } }, seeds);
  const reply = await readReply(res, SettleReply);
  if (!reply.ok) return reply;
  const tx = VersionedTransaction.deserialize(Buffer.from(reply.value.transaction, "base64"));
  const tables = [];
  for (const lookup of tx.message.addressTableLookups) {
    const table = (await connection.getAddressLookupTable(lookup.accountKey, { commitment: "confirmed" })).value;
    if (table === null) return refuse("SETTLEMENT_TX_MISMATCH", `lookup table ${lookup.accountKey.toBase58()} isn't on chain`);
    tables.push(table);
  }
  const neverInTable = [SOL_MINT, ...allMirrors().map((m) => m.devnetMint)];
  const checked = await checkSettlementTransaction(tx, tables, { member, dealer: reply.value.dealer, multisig: multisigAddr, transactionIndex, neverInTable });
  if (!checked.ok) return checked;
  const delivered = await deliveredToVault(view, client, checked.value.delivery, attached.quote.assetMint);
  if (!delivered.ok) return delivered;
  if (delivered.value.units !== BigInt(attached.quote.assetUnits)) {
    return refuse("SETTLEMENT_TX_MISMATCH", `the delivery brings the club ${delivered.value.units} units; the price said ${attached.quote.assetUnits}`);
  }
  return accept({ tx, lastValidBlockHeight: Number(reply.value.lastValidBlockHeight) });
}
