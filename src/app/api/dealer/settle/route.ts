// POST /api/dealer/settle: the dealer's half of an atomic buy (D7, option c). For an approved
// proposal with a quote attached, it reads the payment (T7), builds its private delivery and
// the member's Squads execute into one v0 transaction the member pays for, compressed with
// the club's lookup table, simulates it, signs FIRST and returns it. It sends nothing and
// moves nothing, so a refusal or a timeout costs nobody anything.
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { SOL_MINT } from "@heliuslabs/spr";
import { PublicKey } from "@solana/web3.js";
import { Buffer } from "buffer";
import { checkSettlement } from "@/lib/dealer/guard";
import { allMirrors } from "@/lib/dealer/inventory";
import { serverMirrors } from "@/lib/dealer/mirrorServer";
import { quoteStore, verifyQuote } from "@/lib/dealer/quoteToken";
import { ADDRESS, INDEX, configuredDealer, jsonBody, nowSec, problem } from "@/lib/dealer/routeKit";
import { exclusive, readProposalPayment, vaultIsRegistered, type Dealer } from "@/lib/dealer/server";
import { composeSettlement, notYetCreated, perBuyAccounts, tableContents } from "@/lib/dealer/settle";
import { checkSettlementTransaction } from "@/lib/dealer/settleCheck";
import { settleStore } from "@/lib/dealer/settleIssue";
import { deliveryInstructions, memberCanExecute, signAsDealer, simulateUnsigned } from "@/lib/dealer/settleServer";
import { ensureClubTable } from "@/lib/dealer/table";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Body = z.strictObject({ multisig: z.string().regex(ADDRESS), transactionIndex: z.string().regex(INDEX), member: z.string().regex(ADDRESS) });
type SettleRequest = { multisig: string; transactionIndex: bigint; member: string };

/** Every mint the app knows: none may ever be written into a club's public table. */
/** Mints never put in a club's lookup table (fixed and on-demand mirrors), read per request. */
const neverInTable = (): string[] => [SOL_MINT, ...allMirrors().map((m) => m.devnetMint)];

export async function POST(req: Request): Promise<Response> {
  const cfg = configuredDealer();
  if (!cfg.ok) return cfg.res;
  const parsed = await jsonBody(req, Body, "QUOTE_NOT_ATTACHED", "{ multisig, transactionIndex, member }");
  if (!parsed.ok) return parsed.res;
  const request = { multisig: parsed.body.multisig, transactionIndex: BigInt(parsed.body.transactionIndex), member: parsed.body.member };
  try {
    const dealer = await cfg.dealer;
    return await exclusive(() => settle(dealer, request, cfg.env.DEALER_QUOTE_SECRET));
  } catch (e) {
    return problem(503, "DEALER_UNAVAILABLE", `nothing was signed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** The same transaction again while its blockhash lives (same member), so two valid copies never exist. */
async function stillLive(dealer: Dealer, req: SettleRequest): Promise<Response | undefined> {
  const issued = await settleStore.issued(req.multisig, req.transactionIndex);
  if (issued === undefined) return undefined;
  const height = BigInt(await dealer.connection.getBlockHeight("confirmed"));
  if (height > issued.lastValidBlockHeight) return undefined;
  if (issued.member !== req.member) return problem(409, "SETTLEMENT_PENDING", "another member holds a live transaction for this buy");
  return Response.json({ transaction: issued.transaction, lastValidBlockHeight: issued.lastValidBlockHeight.toString(), dealer: dealer.address, reused: true });
}

async function settle(dealer: Dealer, req: SettleRequest, quoteSecret: string): Promise<Response> {
  const live = await stillLive(dealer, req);
  if (live !== undefined) return live;
  const attached = await settleStore.attached(req.multisig, req.transactionIndex);
  const quote = attached === undefined ? undefined : await quoteStore.get(attached.quoteId);
  const multisigPda = new PublicKey(req.multisig);
  const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
  const vault = vaultPda.toBase58();
  const [onChain, vaultRegistered, canExecute] = await Promise.all([
    quote === undefined ? undefined : readProposalPayment(dealer, req.multisig, req.transactionIndex, quote.payMint),
    vaultIsRegistered(dealer, vault),
    memberCanExecute(dealer, req.multisig, req.member),
  ]);
  const decision = checkSettlement({
    binding: attached,
    quote,
    quoteSignatureValid: quote !== undefined && attached !== undefined && verifyQuote(quote, attached.sig, quoteSecret),
    dealerAddress: dealer.address,
    vaultRegistered,
    memberCanExecute: canExecute,
    nowSec: nowSec(),
    proposal: { multisig: req.multisig, transactionIndex: req.transactionIndex, ...(onChain ?? { status: "missing", onlyRingsInstructions: false, payment: { kind: "unverifiable", reason: "no quote attached" } }) },
  });
  if (!decision.ok) return problem(409, decision.code, decision.detail);
  const order = decision.value;

  const member = new PublicKey(req.member);
  const delivery = await deliveryInstructions(dealer, vault, order.assetMint, order.assetUnits);
  const exec = await multisig.instructions.vaultTransactionExecute({ connection: dealer.connection, multisigPda, transactionIndex: req.transactionIndex, member });
  if (exec.lookupTableAccounts.length > 0) return problem(409, "PROPOSAL_WRONG_SHAPE", "the club's proposal uses lookup tables");
  await serverMirrors();
  const perBuy = [...neverInTable(), order.assetMint, ...perBuyAccounts(multisigPda, req.transactionIndex)];
  const candidates = tableContents([exec.instruction, ...delivery], perBuy);
  const infos = await dealer.connection.getMultipleAccountsInfo(candidates.map((a) => new PublicKey(a)), "confirmed");
  const never = [...perBuy, ...notYetCreated(candidates, infos)];
  const table = await ensureClubTable(dealer, tableContents([exec.instruction, ...delivery], never));

  const { blockhash, lastValidBlockHeight } = await dealer.connection.getLatestBlockhash("confirmed");
  const composed = composeSettlement({ member, blockhash, execute: exec.instruction, delivery, table });
  if (!composed.ok) return problem(409, composed.code, composed.detail);
  const tx = composed.value;
  const simulated = await simulateUnsigned(dealer, tx);
  if (!simulated.ok) return problem(409, "SETTLEMENT_WOULD_FAIL", `simulation failed: ${simulated.detail}`);
  await signAsDealer(dealer, tx);
  const self = await checkSettlementTransaction(tx, [table], { member: req.member, dealer: dealer.address, multisig: req.multisig, transactionIndex: req.transactionIndex, neverInTable: never });
  if (!self.ok) return problem(500, "DEALER_UNAVAILABLE", `the dealer's own transaction failed the member's check: ${self.detail}`);

  const transaction = Buffer.from(tx.serialize()).toString("base64");
  await settleStore.issue(req.multisig, req.transactionIndex, { member: req.member, transaction, lastValidBlockHeight: BigInt(lastValidBlockHeight) });
  return Response.json({ transaction, lastValidBlockHeight: String(lastValidBlockHeight), dealer: dealer.address, table: table.key.toBase58(), simulation: simulated.detail, reused: false });
}
