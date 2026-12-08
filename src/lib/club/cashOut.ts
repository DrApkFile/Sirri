"use client";
// Cash-out from the member's browser (PRD §3.4): a member redeems units at the club's value and
// is paid in SOL, privately, from the vault to their own Gloam account, after the club votes.
//
// Order: the vote is proposed first, then its ledger entry is written. The other way round, a
// proposal that never landed would leave an entry whose vote doesn't exist, and the ledger
// check would refuse for everyone. A vote with no entry is harmless: nobody's browser offers
// to approve it (it reads as a vote with no price and no record), and it can be cancelled.
import * as multisig from "@sqds/multisig";
import { address } from "@solana/kit";
import { PublicKey, type Connection } from "@solana/web3.js";
import { decryptTransactions, deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { backfillAssetRegistry, fetchUserRecord } from "@heliuslabs/spr/wallet";
import { accept, refuse, type Result } from "@/core/errors";
import { redemptionEntry, type RedemptionEntry } from "@/core/shares";
import { PAY_ASSET, TEST_MIRRORS } from "@/lib/dealer/inventory";
import { onlyRingsInstruction, previewOf } from "@/lib/dealer/preview";
import { DecodeError, decodeTransact } from "@/lib/rings/transactDecode";
import { balanceOf, SOL_MINT, type VaultView } from "@/lib/rings/vault";
import { browserConnection, signAndSend, type SendOutcome, type SignTx } from "@/lib/solana/browser";
import { buildApprove, buildExecute } from "@/lib/squads/instructions";
import { buildPaymentProposal } from "./buy";
import { gloamAddressOf, type MessageSigner } from "./findPayments";
import { appendEntry, readLedger } from "./ledgerClient";
import { judgeCashOut, type CashOutVerdict, type PaymentRow } from "./cashOutCheck";
import { loadSnapshot, SOL_KEY, type ClubSnapshot } from "./snapshot";
import type { StoredClub } from "./store";

type Rpc = ClubSnapshot["client"];

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * The approver's check: decrypts cash-out vote `entry.transactionIndex` with the club key on a
 * copy of the vault's wallet (the real one never sees an unexecuted payment) and judges it.
 */
export async function checkCashOutVote(connection: Connection, client: Rpc, view: VaultView, multisigAddr: string, entry: RedemptionEntry): Promise<Result<CashOutVerdict>> {
  const [txPda] = multisig.getTransactionPda({ multisigPda: new PublicKey(multisigAddr), index: entry.transactionIndex });
  const info = await connection.getAccountInfo(txPda, "confirmed");
  if (info === null) return refuse("REDEMPTION_MISMATCH", "the cash-out vote has no payment on chain");
  const [vtx] = multisig.accounts.VaultTransaction.fromAccountInfo(info);
  const shape = onlyRingsInstruction({
    accountKeys: vtx.message.accountKeys.map((k) => k.toBase58()),
    instructions: vtx.message.instructions.map((ix) => ({ programIdIndex: ix.programIdIndex, accountIndexes: Array.from(ix.accountIndexes), data: Uint8Array.from(ix.data) })),
    addressTableLookups: vtx.message.addressTableLookups.length,
  });
  if (!shape.ok) return refuse("REDEMPTION_MISMATCH", shape.detail);
  let preview: ReturnType<typeof previewOf>;
  let expiresAtSec: number;
  try {
    const decoded = decodeTransact(shape.value.data);
    preview = previewOf(decoded, shape.value.accounts, 0n);
    expiresAtSec = Number(decoded.expiryUnixTs);
  } catch (e) {
    if (e instanceof DecodeError) return refuse("REDEMPTION_MISMATCH", `couldn't decode the vote's private payment: ${e.message}`);
    throw e;
  }

  const mints = [SOL_MINT, ...TEST_MIRRORS.map((m) => address(m.devnetMint))];
  const copy = deserializeWallet(serializeWallet(view.wallet));
  const before = new Map(mints.map((m) => [m as string, balanceOf(copy, m)]));
  let report = await decryptTransactions({ wallet: copy, keys: view.keys, transactions: [preview] });
  if (report.unknownAssetIds.length > 0 || report.unknownAssetFields.length > 0) {
    await backfillAssetRegistry(copy, { solanaRpc: client.solanaRpc, commitment: client.commitment });
    report = await decryptTransactions({ wallet: copy, keys: view.keys, transactions: [preview] });
  }
  if (report.unknownAssetIds.length > 0 || report.unknownAssetFields.length > 0) return refuse("REDEMPTION_MISMATCH", "the vote pays in a token Rings doesn't know");
  const deltas = new Map(mints.map((m) => [m as string, balanceOf(copy, m) - (before.get(m) ?? 0n)]));
  const rows: PaymentRow[] = copy
    .privateTransactions()
    .filter((r) => r.id.signature === preview.txSignature)
    .map((r) => ({ kind: r.kind, direction: r.direction, asset: r.asset, amount: r.amount, toViewingKey: r.counterpartyViewingPublicKey === undefined ? undefined : hex(r.counterpartyViewingPublicKey.toBytes()) }));
  const record = await fetchUserRecord({ rpc: client, owner: address(entry.recipient) });
  return judgeCashOut(entry, { deltas, rows, recipientViewingKey: record === undefined ? undefined : hex(record.viewingPublicKey), expiresAtSec }, Math.floor(Date.now() / 1000));
}

export interface ProposedCashOut {
  readonly entry: RedemptionEntry;
  readonly signatures: readonly string[];
}

export interface CashOutWallet extends MessageSigner {
  readonly signTransaction: SignTx;
}

/**
 * Proposes a cash-out of `units` for the connected member (their vote included), then records
 * it. The payout is the member's share of the club's value now, in SOL, rounded down.
 */
export async function proposeCashOut(club: StoredClub, seed: Uint8Array, wallet: CashOutWallet, units: bigint, progress: (step: string) => void): Promise<Result<ProposedCashOut>> {
  progress("Sign the message in your wallet to find your private account (where the money goes)…");
  const gloam = await gloamAddressOf(wallet);
  if (!gloam.ok) return gloam;
  const snap = await loadSnapshot(club, seed, progress);
  if ((await fetchUserRecord({ rpc: snap.client, owner: address(gloam.value) })) === undefined) {
    return refuse("REDEMPTION_NO_ACCOUNT", `Gloam account ${gloam.value} isn't registered with Rings`);
  }
  progress("Checking the club's share records…");
  const ledger = await readLedger(seed, snap.history, snap.redemptions);
  if (!ledger.ok) return ledger;
  if (!ledger.value.checked.ok) return ledger.value.checked;
  const price = snap.prices.get(SOL_KEY);
  if (price === undefined || price.kind === "unpriced") return refuse("PRICE_MISSING", price === undefined ? "no SOL price" : price.reason);

  const connection = browserConnection(window.location.origin);
  const multisigPda = new PublicKey(club.multisig);
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
  const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;
  const entry = redemptionEntry({
    seq: ledger.value.entries.length,
    member: wallet.address,
    recipient: gloam.value,
    transactionIndex,
    payMint: snap.solMint,
    decimals: PAY_ASSET.decimals,
    price: { usd: price.usd, source: price.source, pricedAtSec: price.pricedAtSec },
    nav: snap.nav,
    units,
    ledger: ledger.value.checked.value,
    available: balanceOf(snap.view.wallet, SOL_MINT),
    recordedAtSec: Math.floor(Date.now() / 1000),
  });
  if (!entry.ok) return entry;

  progress("Preparing the club's private payment to you (this can take a minute)…");
  const member = new PublicKey(wallet.address);
  const built = await buildPaymentProposal(connection, snap.client, snap.view, multisigPda, member, gloam.value, entry.value.amountBase);
  if (built.transactionIndex !== transactionIndex) return refuse("LEDGER_CONFLICT", "someone started another vote at the same moment; try again");
  const signatures: string[] = [];
  for (const [i, batch] of built.batches.entries()) {
    progress(`Approve in your wallet (${i + 1} of ${built.batches.length})…`);
    const sent = await signAndSend(connection, member, batch, wallet.signTransaction);
    signatures.push(sent.signature);
    if (sent.kind === "failed") return refuse(i === 0 ? "REDEMPTION_NOT_PROPOSED" : "REDEMPTION_NOT_RECORDED", `the vote didn't go through (${sent.signature}): ${sent.error}`);
    if (sent.kind === "unknown") return refuse("REDEMPTION_NOT_RECORDED", `we couldn't confirm the vote (${sent.signature}); check Solscan, and cancel it from the list if it landed`);
  }
  progress("Recording the cash-out in the club's share records…");
  const written = await appendEntry(seed, entry.value);
  if (!written.ok) return refuse("REDEMPTION_NOT_RECORDED", `the vote is open but its record wasn't saved: ${written.detail}`);
  if (!written.value) return refuse("REDEMPTION_NOT_RECORDED", "another record was written at the same moment, so this cash-out's value is out of date");
  return accept({ entry: entry.value, signatures });
}

/** Approves a cash-out vote, after the approver's check passes in this browser. */
export async function approveCashOut(snap: ClubSnapshot, multisigAddr: string, entry: RedemptionEntry, member: PublicKey, signTransaction: SignTx): Promise<Result<SendOutcome>> {
  const connection = browserConnection(window.location.origin);
  const checked = await checkCashOutVote(connection, snap.client, snap.view, multisigAddr, entry);
  if (!checked.ok) return checked;
  return accept(await signAndSend(connection, member, [buildApprove(new PublicKey(multisigAddr), entry.transactionIndex, member)], signTransaction));
}

/** Runs an approved cash-out (any member), checked again first: the vault pays the member privately. */
export async function payOutCashOut(snap: ClubSnapshot, multisigAddr: string, entry: RedemptionEntry, member: PublicKey, signTransaction: SignTx): Promise<Result<SendOutcome>> {
  const connection = browserConnection(window.location.origin);
  const checked = await checkCashOutVote(connection, snap.client, snap.view, multisigAddr, entry);
  if (!checked.ok) return checked;
  const exec = await buildExecute(connection, new PublicKey(multisigAddr), entry.transactionIndex, member);
  if (exec.lookupTableAccounts.length > 0) return refuse("REDEMPTION_MISMATCH", "the vote uses lookup tables, which Sirri never builds");
  return accept(await signAndSend(connection, member, exec.instructions, signTransaction));
}
