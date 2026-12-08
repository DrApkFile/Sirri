// POST /api/dealer/bind: attach a fresh quote to the club's buy proposal, right after it was
// created (PRD §3.3 step 3). Single-use on both sides. GET: the attached terms, so every
// member sees the price they are approving.
import { z } from "zod";
import * as multisig from "@sqds/multisig";
import { PublicKey } from "@solana/web3.js";
import { checkBinding } from "@/lib/dealer/guard";
import { quoteStore, verifyQuote } from "@/lib/dealer/quoteToken";
import { ADDRESS, INDEX, configuredDealer, jsonBody, nowSec, problem } from "@/lib/dealer/routeKit";
import { exclusive } from "@/lib/dealer/server";
import { settleStore } from "@/lib/dealer/settleIssue";
import { proposalStatus } from "@/lib/squads/instructions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({ quoteId: z.uuid(), sig: z.string().regex(/^[A-Za-z0-9_-]{43}$/), multisig: z.string().regex(ADDRESS), transactionIndex: z.string().regex(INDEX) });

export async function POST(req: Request): Promise<Response> {
  const cfg = configuredDealer();
  if (!cfg.ok) return cfg.res;
  const parsed = await jsonBody(req, Body, "QUOTE_UNKNOWN", "{ quoteId, sig, multisig, transactionIndex }");
  if (!parsed.ok) return parsed.res;
  const { quoteId, sig, transactionIndex: indexText } = parsed.body;
  const transactionIndex = BigInt(indexText);
  const ms = parsed.body.multisig;
  try {
    const dealer = await cfg.dealer;
    return await exclusive(async () => {
      const quote = await quoteStore.get(quoteId);
      const decision = checkBinding({
        quote,
        quoteSignatureValid: quote !== undefined && verifyQuote(quote, sig, cfg.env.DEALER_QUOTE_SECRET),
        multisig: ms,
        transactionIndex,
        quoteAlreadyBound: (await settleStore.isQuoteBound(quoteId)) || (await quoteStore.used()).has(quoteId),
        proposalAlreadyBound: (await settleStore.attached(ms, transactionIndex)) !== undefined,
        proposalStatus: await proposalStatus(dealer.connection, new PublicKey(ms), transactionIndex),
        nowSec: nowSec(),
      });
      if (!decision.ok) return problem(409, decision.code, decision.detail);
      // Decided above on a read; claimed here with compare-and-set, so a second instance can't attach it too.
      if (!(await quoteStore.claimUse(quoteId))) return problem(409, "QUOTE_USED", "this price was used meanwhile");
      if (!(await settleStore.attachOnce({ ...decision.value, sig }))) return problem(409, "QUOTE_USED", "a price was attached to this buy meanwhile");
      return Response.json({ attached: true, boundAtSec: decision.value.boundAtSec });
    });
  } catch (e) {
    return problem(503, "DEALER_UNAVAILABLE", `nothing was attached: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const ms = url.searchParams.get("multisig") ?? "";
  const index = url.searchParams.get("index") ?? "";
  if (!ADDRESS.test(ms) || !INDEX.test(index)) return problem(400, "QUOTE_UNKNOWN", "expected ?multisig=&index=");
  const attached = await settleStore.attached(ms, BigInt(index));
  const quote = attached === undefined ? undefined : await quoteStore.get(attached.quoteId);
  const terms = attached === undefined ? undefined : await settleStore.terms(attached.quoteId);
  if (attached === undefined || quote === undefined || terms === undefined) return problem(404, "QUOTE_NOT_ATTACHED", "no quote is attached to this proposal on this dealer");
  const [vault] = multisig.getVaultPda({ multisigPda: new PublicKey(ms), index: 0 });
  return Response.json({
    quote: { ...quote, assetUnits: quote.assetUnits.toString(), payUnits: quote.payUnits.toString() },
    terms,
    boundAtSec: attached.boundAtSec,
    vault: vault.toBase58(),
  });
}
