// The demo seed's steps, each through the same app code a member's browser runs (import this only
// after installBrowserShim). Before redoing a step that may already have happened, each reads the
// chain (or the club's records) first; a private payment whose outcome is unknown stops the run.
import * as multisig from "@sqds/multisig";
import { PublicKey } from "@solana/web3.js";
import { inviteUrl, toBase64Url } from "@/lib/club/invite";
import { base64UrlToBytes, loadSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { browserConnection, sendSigned, signAndSend, signPresigned, type SendOutcome } from "@/lib/solana/browser";
import { buildApprove, buildCancel, buildCreateClub, buildReject, proposalStatus, type ProposalStatus } from "@/lib/squads/instructions";
import { fundVault, readSetup } from "@/lib/club/setup";
import { clubContext, runSetupStep } from "@/lib/club/setupSteps";
import { addMoney } from "@/lib/club/contribute";
import { recordPayment } from "@/lib/club/recordPayment";
import { attachQuote, buildBuyProposal, fetchAttached, requestQuote, requestCheckedSettlement, type QuoteOffer } from "@/lib/club/buy";
import { approveCashOut, payOutCashOut, proposeCashOut } from "@/lib/club/cashOut";
import { readLedger } from "@/lib/club/ledgerClient";
import { isRedemption, type RedemptionEntry } from "@/core/shares";
import { chatKey, openMessage, sealMessage } from "@/lib/club/chat";
import { openChatSession, readChat, sendChat } from "@/lib/club/chatClient";
import { sendListing } from "@/lib/community/listClient";
import { TEST_MIRRORS, type MirrorAsset } from "@/lib/dealer/inventory";
import { NETWORK } from "@/lib/network";
import { SETTLE_WINDOW_SEC } from "@/lib/dealer/guard";
import { BUY_USD, COST, priceVerdict, thresholdOf, votersToEnd, type ClubPlan, type Step, type WalletName } from "./plan";
import type { KeyWallet } from "./browserShim";
import type { SeedState } from "./state";

export interface RunCtx {
  readonly origin: string;
  readonly state: SeedState;
  readonly save: () => void;
  readonly wallets: Readonly<Record<WalletName, KeyWallet>>;
  readonly log: (line: string) => void;
  /** What the club's buys buy; the demo seed leaves it out and buys the first mirror (tSPYx). */
  readonly buyAsset?: MirrorAsset;
  /** Sends `lamports` more to a wallet before a step costs more than planned (a buy proposed again). */
  readonly topUp?: (wallet: WalletName, lamports: bigint, key: string) => Promise<void>;
}

/** Stops the run: a human must look before anything else is sent (an unknown private payment, say). */
export class NeedsHuman extends Error {}

/**
 * The step's buy was proposed again (its price ran out), so the steps after the proposal start
 * over: the caller marks nothing done and goes on with the first step not done.
 */
export class Redo extends Error {}

/** A buy's price must still hold this long before an approval (the approvals and completion follow within minutes). */
export const APPROVE_MIN_LEFT_SEC = 15 * 60;
/** ...and this long before completing it. */
export const COMPLETE_MIN_LEFT_SEC = 2 * 60;
/** A kept quote closer than this to expiring isn't attached; the buy is proposed again. */
const QUOTE_MIN_LEFT_SEC = 20;

const BUY_ASSET = TEST_MIRRORS[0];

function storedClub(ctx: RunCtx, plan: ClubPlan): StoredClub & { seed: Uint8Array } {
  const c = ctx.state.clubs[plan.id];
  if (c === undefined) throw new Error(`${plan.id} isn't created yet`);
  return { multisig: c.multisig, vault: c.vault, seedB64u: c.seedB64u, name: plan.name, theme: plan.theme, inviteUrl: c.inviteUrl, seed: base64UrlToBytes(c.seedB64u) };
}

function landedOrThrow(sent: SendOutcome, what: string): string[] {
  if (sent.kind === "landed") return [sent.signature];
  if (sent.kind === "failed") throw new Error(`${what} failed on chain (${sent.signature}): ${sent.error}. Nothing changed; rerun to try again.`);
  throw new Error(`${what} not confirmed (${sent.signature}); its blockhash has expired. Rerun: the chain is checked before anything is sent again.`);
}

const note = (ctx: RunCtx, key: string) => (ctx.state.notes[key] ??= {});
const conn = (ctx: RunCtx) => browserConnection(ctx.origin);
const msPda = (club: StoredClub) => new PublicKey(club.multisig);

async function approvedBy(ctx: RunCtx, club: StoredClub, index: bigint): Promise<string[]> {
  const [pda] = multisig.getProposalPda({ multisigPda: msPda(club), transactionIndex: index });
  const p = await multisig.accounts.Proposal.fromAccountAddress(conn(ctx), pda).catch(() => undefined);
  return p === undefined ? [] : p.approved.map((k) => k.toBase58());
}

/** Runs one step; returns the signatures it sent (none when the chain shows it already done). */
export async function runStep(ctx: RunCtx, plan: ClubPlan, step: Step): Promise<string[]> {
  const w = ctx.wallets[step.actor];
  switch (step.kind) {
    case "create":
      return createClub(ctx, plan, w);
    case "setup-propose":
    case "setup-approve":
    case "setup-execute":
      return setupStep(ctx, plan, step, w);
    case "list": {
      const club = storedClub(ctx, plan);
      const r = await sendListing(club, w.address, w.signMessage, "list", club.seed);
      if (!r.ok) throw new Error(`listing refused (${String(r.code)}, HTTP ${r.status})`);
      return [];
    }
    case "pay":
      return pay(ctx, plan, step, w);
    case "record":
      return record(ctx, plan, step, w);
    case "chat":
      return chat(ctx, plan, step, w);
    case "buy-propose":
      return buyPropose(ctx, plan, step, w);
    case "buy-attach":
      return buyAttach(ctx, plan, step);
    case "buy-approve":
      if (await freshBuy(ctx, plan, step, APPROVE_MIN_LEFT_SEC)) throw new Redo(`${plan.name}: buy ${String(step.n)} was proposed again; its approvals start over`);
      return voteApprove(ctx, storedClub(ctx, plan), buyIndex(ctx, plan, step), w);
    case "buy-complete":
      return buyComplete(ctx, plan, step, w);
    case "cashout-propose":
      return cashOutPropose(ctx, plan, w);
    case "cashout-approve":
    case "cashout-pay":
      return cashOutVote(ctx, plan, step, w);
  }
}

async function createClub(ctx: RunCtx, plan: ClubPlan, w: KeyWallet): Promise<string[]> {
  const connection = conn(ctx);
  const known = ctx.state.clubs[plan.id];
  if (known !== undefined && (await connection.getAccountInfo(new PublicKey(known.multisig), "confirmed")) !== null) return []; // an earlier run's create landed
  const members = plan.members.map((m) => ctx.wallets[m].keypair.publicKey);
  const club = await buildCreateClub(connection, w.keypair.publicKey, members, thresholdOf(members.length));
  const seed = crypto.getRandomValues(new Uint8Array(32)); // the club key, as the create form makes it
  const multisigAddr = club.multisigPda.toBase58();
  // Kept before sending: if the outcome is lost, the next run finds this multisig on chain and adopts it.
  ctx.state.clubs[plan.id] = {
    multisig: multisigAddr,
    vault: club.vaultPda.toBase58(),
    seedB64u: toBase64Url(seed),
    createKey: Array.from(club.createKey.secretKey),
    inviteUrl: inviteUrl(ctx.origin, { multisig: multisigAddr, seed, name: plan.name, theme: plan.theme }),
  };
  ctx.save();
  const sent = await signAndSend(connection, w.keypair.publicKey, [club.instruction, fundVault(w.keypair.publicKey, club.vaultPda)], w.signTransaction, (tx) => tx.sign([club.createKey]));
  return landedOrThrow(sent, "creating the club");
}

async function setupStep(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const club = storedClub(ctx, plan);
  const c = await clubContext(club, club.seed);
  const now = await readSetup(c.connection, c.client, c.view, c.multisigPda);
  if (now.kind === "foreign") throw new NeedsHuman(`${plan.name}: ${now.detail}`);
  if (now.kind === "registered") return [];
  if (step.kind === "setup-propose" && now.kind === "pending") return [];
  if (step.kind === "setup-approve" && now.kind === "pending" && (now.approvedBy.includes(w.address) || now.status === "approved")) return [];
  const which = step.kind === "setup-propose" ? "propose" : step.kind === "setup-approve" ? "approve" : "execute";
  return landedOrThrow(await runSetupStep(which, club, club.seed, w.keypair.publicKey, w.signTransaction), `setup (${which})`);
}

async function pay(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const n = note(ctx, step.id);
  if (n.signature !== undefined) return [];
  if (ctx.state.started[step.id] !== undefined) {
    throw new NeedsHuman(`${plan.name}: ${step.actor}'s private payment was started in an earlier run and its outcome isn't known. Open the club with its invite link as ${step.actor} and use "Find my payments", then remove "${step.id}" from "started" in the state file.`);
  }
  const lamports = plan.contributions[step.actor];
  if (lamports === undefined) throw new Error(`${step.actor} has no contribution in ${plan.id}`);
  const club = storedClub(ctx, plan);
  ctx.state.started[step.id] = { at: Math.floor(Date.now() / 1000), signatures: [] };
  ctx.save();
  const paid = await addMoney({ wallet: w, network: NETWORK, origin: ctx.origin, vault: club.vault, lamports, progress: ctx.log });
  if (paid.kind === "failed") {
    delete ctx.state.started[step.id]; // nothing was paid: safe to try again
    ctx.save();
    throw new Error(`${plan.name}: ${step.actor}'s payment failed (${paid.signature}): ${paid.error}`);
  }
  if (paid.kind === "unknown") {
    ctx.state.started[step.id] = { at: Math.floor(Date.now() / 1000), signatures: [paid.signature] };
    ctx.save();
    throw new NeedsHuman(`${plan.name}: ${step.actor}'s payment ${paid.signature} isn't confirmed. Check Solscan before anything else.`);
  }
  n.signature = paid.signature;
  n.lamports = lamports.toString();
  if (paid.slot !== undefined) n.slot = paid.slot.toString();
  delete ctx.state.started[step.id];
  return [paid.signature];
}

async function record(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const paid = ctx.state.notes[`${plan.id}:pay:${step.actor}`];
  if (paid?.signature === undefined || paid.lamports === undefined) throw new Error(`${step.actor}'s payment into ${plan.id} isn't known`);
  const club = storedClub(ctx, plan);
  const payment = { multisig: club.multisig, member: w.address, signature: paid.signature, lamports: paid.lamports };
  const done = await recordPayment(club, club.seed, payment, ctx.log, paid.slot === undefined ? undefined : BigInt(paid.slot));
  if (done.ok || done.code === "QUOTE_USED") return []; // QUOTE_USED: already recorded, as the app treats it
  throw new Error(`${plan.name}: share not recorded (${done.code}: ${done.detail})`);
}

async function chat(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const line = plan.chat[step.n ?? -1];
  if (line === undefined) throw new Error(`no chat line ${String(step.n)} in ${plan.id}`);
  const club = storedClub(ctx, plan);
  const session = await openChatSession(club.multisig, w.address, w.signMessage, club.seed);
  if (!session.ok) throw new Error(`chat sign-in refused (${String(session.code)}, HTTP ${session.status})`);
  const key = await chatKey(club.seed);
  const read = await readChat(session.value, 0, club.seed);
  if (!read.ok) throw new Error(`chat read refused (${String(read.code)}, HTTP ${read.status})`);
  const opened = await Promise.all(read.value.messages.map((m) => openMessage(key, club.multisig, m)));
  if (opened.some((m) => m.kind === "text" && m.sender === w.address && m.text === line.text)) return []; // sent by an earlier run
  const sent = await sendChat(session.value, await sealMessage(key, club.multisig, w.address, line.text), club.seed);
  if (!sent.ok) throw new Error(`chat send refused (${String(sent.code)}, HTTP ${sent.status})`);
  return [];
}

function buyIndex(ctx: RunCtx, plan: ClubPlan, step: Step): bigint {
  const index = ctx.state.notes[`${plan.id}:buy:${step.n}`]?.index;
  if (index === undefined) throw new Error(`buy ${step.n} in ${plan.id} has no vote yet`);
  return BigInt(index);
}

async function buyPropose(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const n = note(ctx, `${plan.id}:buy:${step.n}`);
  const club = storedClub(ctx, plan);
  if (n.index !== undefined && (await proposalStatus(conn(ctx), msPda(club), BigInt(n.index))) !== "missing") return [];
  return proposeAndAttach(ctx, plan, step.n ?? 0, w);
}

/**
 * As on the Buy screen: the club is read, the price fetched, the vote built and sent, and the
 * price attached at once, while the quote is fresh (it lives QUOTE_TTL_SEC, 5 minutes).
 */
async function proposeAndAttach(ctx: RunCtx, plan: ClubPlan, buy: number, w: KeyWallet): Promise<string[]> {
  const n = note(ctx, `${plan.id}:buy:${buy}`);
  const club = storedClub(ctx, plan);
  const connection = conn(ctx);
  const asset = ctx.buyAsset ?? BUY_ASSET;
  if (asset === undefined) throw new Error("the dealer sells nothing");
  const snap = await loadSnapshot(club, club.seed, ctx.log);
  const offer = await requestQuote(club.multisig, asset.devnetMint, BUY_USD, [club.seed]);
  if (!offer.ok) throw new Error(`${plan.name}: no price (${offer.code}: ${offer.detail})`);
  const built = await buildBuyProposal(connection, snap.client, snap.view, msPda(club), w.keypair.publicKey, offer.value);
  n.index = built.transactionIndex.toString();
  n.offer = JSON.stringify(offer.value);
  ctx.save();
  const sigs: string[] = [];
  for (const batch of built.batches) sigs.push(...landedOrThrow(await signAndSend(connection, w.keypair.publicKey, batch, w.signTransaction), "proposing the buy"));
  const attached = await attachQuote(offer.value, club.multisig, built.transactionIndex, [club.seed]);
  if (!attached.ok) throw new Error(`${plan.name}: buy #${built.transactionIndex} was proposed but its price wasn't attached (${attached.code}: ${attached.detail}). Rerun: the buy is proposed again if its price ran out.`);
  return sigs;
}

async function buyAttach(ctx: RunCtx, plan: ClubPlan, step: Step): Promise<string[]> {
  await freshBuy(ctx, plan, step, QUOTE_MIN_LEFT_SEC);
  return [];
}

/** Why a buy can't settle any more, or undefined when it still can (attaching a kept, still-fresh price if needed). */
async function staleBuy(ctx: RunCtx, plan: ClubPlan, club: StoredClub & { seed: Uint8Array }, index: bigint, status: ProposalStatus, buy: number, minLeftSec: number): Promise<string | undefined> {
  if (status === "rejected" || status === "cancelled") return `vote #${index} is ${status}`;
  if (status !== "active" && status !== "approved") throw new NeedsHuman(`${plan.name}: vote #${index} is ${status}`);
  const attached = await fetchAttached(club.multisig, index, [club.seed]);
  if (!attached.ok && attached.code !== "QUOTE_NOT_ATTACHED") throw new Error(`${plan.name}: couldn't read buy #${index}'s price (${attached.code}: ${attached.detail})`);
  const offer = JSON.parse(ctx.state.notes[`${plan.id}:buy:${buy}`]?.offer ?? "null") as QuoteOffer | null;
  const verdict = priceVerdict({
    boundAtSec: attached.ok ? attached.value.boundAtSec : undefined,
    quoteExpiresAtSec: offer?.quote.expiresAtSec,
    nowSec: Math.floor(Date.now() / 1000),
    windowSec: SETTLE_WINDOW_SEC,
    minLeftSec,
    quoteMinLeftSec: QUOTE_MIN_LEFT_SEC,
  });
  if (verdict.kind === "ok") return undefined;
  if (verdict.kind === "stale" || offer === null) return verdict.kind === "stale" ? verdict.why : "its price wasn't kept";
  const done = await attachQuote(offer, club.multisig, index, [club.seed]);
  if (done.ok) return undefined; // attached just now: its window starts now
  if (done.code === "QUOTE_EXPIRED") return "its price expired before it was attached";
  throw new NeedsHuman(`${plan.name}: buy #${index} has no price attached (${done.code}: ${done.detail}).`);
}

/**
 * Makes sure the step's buy can still settle: its price attached and holding at least `minLeftSec`.
 * If not (the price expired before it was attached, or its window ran out), ends that vote with
 * the members who haven't approved it (reject; cancel if already approved) and proposes the buy
 * again with a new price, attached at once. Returns true when it proposed again.
 */
async function freshBuy(ctx: RunCtx, plan: ClubPlan, step: Step, minLeftSec: number): Promise<boolean> {
  const buy = step.n ?? 0;
  const club = storedClub(ctx, plan);
  const index = buyIndex(ctx, plan, step);
  const connection = conn(ctx);
  const status = await proposalStatus(connection, msPda(club), index);
  if (status === "executed") return false;
  const why = await staleBuy(ctx, plan, club, index, status, buy, minLeftSec);
  if (why === undefined) return false;
  const proposer = plan.buys[buy - 1]?.by;
  if (proposer === undefined) throw new Error(`${plan.id} has no buy ${buy}`);
  ctx.log(`buy #${index} can't settle: ${why}. Ending that vote and proposing the buy again with a new price.`);
  const n = (ctx.state.repriced ??= {});
  const k = Object.keys(n).filter((id) => id.startsWith(`${plan.id}:buy:${buy}:`)).length;
  const id = `${plan.id}:buy:${buy}:${k}`;
  const sigs = await endVote(ctx, plan, club, index, status);
  await ctx.topUp?.(proposer, COST.proposeFee + COST.proposalRent, id);
  sigs.push(...(await proposeAndAttach(ctx, plan, buy, ctx.wallets[proposer])));
  n[id] = { at: Math.floor(Date.now() / 1000), replaced: index.toString(), index: note(ctx, `${plan.id}:buy:${buy}`).index ?? "", signatures: sigs };
  // The new vote needs its approvals again: those steps (and completing it) are no longer done.
  for (const d of Object.keys(ctx.state.done)) if (d.startsWith(`${plan.id}:buy-approve:${buy}:`) || d === `${plan.id}:buy-complete:${buy}`) delete ctx.state.done[d];
  ctx.save();
  return true;
}

/** Ends an open (reject) or approved (cancel) vote with members' votes, as the Votes tab's Cancel does. */
async function endVote(ctx: RunCtx, plan: ClubPlan, club: StoredClub, index: bigint, status: ProposalStatus): Promise<string[]> {
  if (status === "rejected" || status === "cancelled") return [];
  const [pda] = multisig.getProposalPda({ multisigPda: msPda(club), transactionIndex: index });
  const p = await multisig.accounts.Proposal.fromAccountAddress(conn(ctx), pda);
  const approved = new Set(p.approved.map((x) => x.toBase58()));
  const reject = status === "active";
  const voters = votersToEnd({
    members: plan.members.map((m) => ({ name: m, address: ctx.wallets[m].address })),
    approved,
    voted: new Set((reject ? p.rejected : p.cancelled).map((x) => x.toBase58())),
    threshold: thresholdOf(plan.members.length),
    reject,
  });
  if (voters === undefined) throw new NeedsHuman(`${plan.name}: vote #${index} can't be ended by the members who haven't approved it. Cancel it from the club's Votes tab.`);
  const sigs: string[] = [];
  for (const m of voters) {
    const w = ctx.wallets[m];
    const ix = reject ? buildReject(msPda(club), index, w.keypair.publicKey) : buildCancel(msPda(club), index, w.keypair.publicKey);
    sigs.push(...landedOrThrow(await signAndSend(conn(ctx), w.keypair.publicKey, [ix], w.signTransaction), `${reject ? "rejecting" : "cancelling"} vote #${index}`));
  }
  const after = await proposalStatus(conn(ctx), msPda(club), index);
  if (after !== "rejected" && after !== "cancelled") throw new Error(`${plan.name}: vote #${index} is still ${after} after ${sigs.length} vote(s) to end it`);
  return sigs;
}

async function voteApprove(ctx: RunCtx, club: StoredClub, index: bigint, w: KeyWallet): Promise<string[]> {
  const status = await proposalStatus(conn(ctx), msPda(club), index);
  if (status === "approved" || status === "executed" || (await approvedBy(ctx, club, index)).includes(w.address)) return [];
  if (status !== "active") throw new NeedsHuman(`vote #${index} is ${status}`);
  return landedOrThrow(await signAndSend(conn(ctx), w.keypair.publicKey, [buildApprove(msPda(club), index, w.keypair.publicKey)], w.signTransaction), `approving vote #${index}`);
}

async function buyComplete(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const club = storedClub(ctx, plan);
  const index = buyIndex(ctx, plan, step);
  const connection = conn(ctx);
  if ((await proposalStatus(connection, msPda(club), index)) === "executed") return [];
  if (await freshBuy(ctx, plan, step, COMPLETE_MIN_LEFT_SEC)) throw new Redo(`${plan.name}: buy ${String(step.n)} was proposed again; its approvals start over`);
  const attached = await fetchAttached(club.multisig, index, [club.seed]);
  if (!attached.ok) throw new NeedsHuman(`${plan.name}: buy #${index} has no attached price (${attached.code})`);
  const snap = await loadSnapshot(club, club.seed, ctx.log);
  const checked = await requestCheckedSettlement(connection, snap.client, snap.view, club.multisig, index, w.address, attached.value, [club.seed]);
  if (!checked.ok) throw new Error(`${plan.name}: settlement refused (${checked.code}: ${checked.detail}). Nothing was signed.`);
  const signed = await signPresigned(checked.value.tx, w.signTransaction);
  if (!signed.ok) throw new Error(`${plan.name}: ${signed.code}`);
  return landedOrThrow(await sendSigned(connection, signed.value, checked.value.lastValidBlockHeight), "completing the buy");
}

async function openRedemption(ctx: RunCtx, club: StoredClub & { seed: Uint8Array }, member: string): Promise<{ entry: RedemptionEntry | undefined; units: bigint }> {
  const snap = await loadSnapshot(club, club.seed, ctx.log);
  const ledger = await readLedger(club.seed, snap.history, snap.redemptions);
  if (!ledger.ok || !ledger.value.checked.ok) throw new Error(`${club.name}: share records unreadable`);
  const entry = ledger.value.entries.filter(isRedemption).find((e) => e.member === member && ctx.state.notes[`${club.multisig}:cashout`]?.index === e.transactionIndex.toString());
  return { entry, units: ledger.value.checked.value.byMember.get(member) ?? 0n };
}

async function cashOutPropose(ctx: RunCtx, plan: ClubPlan, w: KeyWallet): Promise<string[]> {
  const club = storedClub(ctx, plan);
  const n = note(ctx, `${club.multisig}:cashout`);
  if (n.index !== undefined) return [];
  if (ctx.state.started[`${plan.id}:cashout`] !== undefined) throw new NeedsHuman(`${plan.name}: a cash-out was started and its outcome isn't known. Check the club's Votes tab.`);
  const { units } = await openRedemption(ctx, club, w.address);
  if (units === 0n) throw new Error(`${plan.name}: ${w.address} has no units to cash out`);
  ctx.state.started[`${plan.id}:cashout`] = { at: Math.floor(Date.now() / 1000), signatures: [] };
  ctx.save();
  const done = await proposeCashOut(club, club.seed, w, (units * BigInt(plan.cashOut?.percent ?? 25)) / 100n, ctx.log);
  if (!done.ok) {
    if (done.code !== "REDEMPTION_NOT_RECORDED") delete ctx.state.started[`${plan.id}:cashout`];
    ctx.save();
    throw new Error(`${plan.name}: cash-out not proposed (${done.code}: ${done.detail})`);
  }
  n.index = done.value.entry.transactionIndex.toString();
  delete ctx.state.started[`${plan.id}:cashout`];
  return [...done.value.signatures];
}

async function cashOutVote(ctx: RunCtx, plan: ClubPlan, step: Step, w: KeyWallet): Promise<string[]> {
  const club = storedClub(ctx, plan);
  const index = ctx.state.notes[`${club.multisig}:cashout`]?.index;
  if (index === undefined || plan.cashOut === undefined) throw new Error(`${plan.name}: no cash-out vote yet`);
  const connection = conn(ctx);
  const status = await proposalStatus(connection, msPda(club), BigInt(index));
  if (status === "executed") return [];
  if (step.kind === "cashout-approve" && (status === "approved" || (await approvedBy(ctx, club, BigInt(index))).includes(w.address))) return [];
  const proposer = ctx.wallets[plan.cashOut.by].address;
  const { entry } = await openRedemption(ctx, club, proposer);
  if (entry === undefined) throw new NeedsHuman(`${plan.name}: cash-out #${index} isn't in the share records`);
  const snap = await loadSnapshot(club, club.seed, ctx.log);
  const run = step.kind === "cashout-approve" ? approveCashOut : payOutCashOut;
  const sent = await run(snap, club.multisig, entry, w.keypair.publicKey, w.signTransaction);
  if (!sent.ok) throw new Error(`${plan.name}: ${sent.code}: ${sent.detail}`);
  return landedOrThrow(sent.value, step.kind === "cashout-approve" ? "approving the cash-out" : "paying out");
}

