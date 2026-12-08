// POST /api/dealer/deliver: reads the club's approved, unexecuted payment proposal (spike
// T7), checks it against the quote, then delivers the asset privately to the club vault.
// One delivery at a time. The quote and proposal are marked used BEFORE the send, so a
// crash or an unknown outcome can never be filled twice.
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { PublicKey } from "@solana/web3.js";
import { readServerEnv } from "@/config/env";
import type { RefusalCode } from "@/core/errors";
import { checkDelivery, proposalKey } from "@/lib/dealer/guard";
import { quoteStore, verifyQuote } from "@/lib/dealer/quoteToken";
import { exclusive, getDealer, readProposalPayment, sendDelivery, signDelivery, vaultIsRegistered, type Dealer } from "@/lib/dealer/server";
import { solscanTx } from "@/lib/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Body = z.strictObject({
  quoteId: z.uuid(),
  sig: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  multisig: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  transactionIndex: z.string().regex(/^\d{1,19}$/),
});
type DeliverRequest = z.infer<typeof Body>;

export async function POST(req: Request): Promise<Response> {
  const read = readServerEnv();
  if (!read.ok) return problem(503, read.code, read.detail);
  const env = read.value;
  if (env.DEALER_QUOTE_SECRET === undefined || env.HELIUS_API_KEY === undefined || env.DEALER_SECRET === undefined) {
    return problem(503, "NOT_BUILT", "dealer is not configured on this server");
  }
  const dealer = getDealer({ secret: env.DEALER_SECRET, heliusApiKey: env.HELIUS_API_KEY, network: env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK });
  if (!dealer.ok) return problem(503, dealer.code, dealer.detail);

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return problem(400, "QUOTE_UNKNOWN", "body must be JSON");
  }
  const body = Body.safeParse(json);
  if (!body.success) return problem(400, "QUOTE_UNKNOWN", "expected { quoteId, sig, multisig, transactionIndex }");

  const quoteSecret = env.DEALER_QUOTE_SECRET;
  try {
    return await exclusive(async () => deliver(await dealer.value, body.data, quoteSecret));
  } catch (e) {
    return problem(503, "DEALER_UNAVAILABLE", `nothing was delivered: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function deliver(dealer: Dealer, req: DeliverRequest, quoteSecret: string): Promise<Response> {
  const quote = await quoteStore.get(req.quoteId);
  if (quote === undefined) return problem(409, "QUOTE_UNKNOWN", "no such quote");
  const transactionIndex = BigInt(req.transactionIndex);
  const [vaultPda] = multisig.getVaultPda({ multisigPda: new PublicKey(req.multisig), index: 0 });
  const vault = vaultPda.toBase58();
  const [onChain, vaultRegistered] = await Promise.all([
    readProposalPayment(dealer, req.multisig, transactionIndex, quote.payMint),
    vaultIsRegistered(dealer, vault),
  ]);

  const decision = checkDelivery({
    quote,
    quoteSignatureValid: verifyQuote(quote, req.sig, quoteSecret),
    usedQuoteIds: await quoteStore.used(),
    filledProposals: await quoteStore.filledProposals(),
    dealerAddress: dealer.address,
    vaultRegistered,
    nowSec: Math.floor(Date.now() / 1000),
    proposal: { multisig: req.multisig, transactionIndex, ...onChain },
  });
  if (!decision.ok) return problem(409, decision.code, decision.detail);

  const signed = await signDelivery(dealer, vault, decision.value.assetMint, decision.value.assetUnits);
  // Claimed before sending, with compare-and-set: a second request or instance can't fill it too.
  if (!(await quoteStore.claimFill(decision.value.quoteId, proposalKey(req.multisig, transactionIndex)))) return problem(409, "QUOTE_USED", "this price or buy was filled meanwhile");

  const outcome = await sendDelivery(dealer, signed);
  const evidence = { signature: outcome.signature, solscan: solscanTx(outcome.signature) };
  switch (outcome.kind) {
    case "landed":
      return Response.json({ outcome: "landed", ...evidence });
    case "unknown":
      return Response.json({ outcome: "unknown", detail: `${outcome.reason}; check Solscan before doing anything else`, ...evidence }, { status: 202 });
    case "failed":
      return Response.json({ outcome: "failed", error: "DEALER_UNAVAILABLE", detail: `delivery failed on chain: ${outcome.error}`, ...evidence }, { status: 502 });
  }
}

function problem(status: number, code: RefusalCode, detail: string): Response {
  return Response.json({ error: code, detail }, { status });
}
